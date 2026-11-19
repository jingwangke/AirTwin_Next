"""Bounded tool-calling runtime. No database credentials, shell, or user bearer tokens."""
from __future__ import annotations
import json
import os
import re
import time
from pathlib import Path
from urllib.request import Request, urlopen, HTTPRedirectHandler, build_opener
from urllib.error import HTTPError
from urllib.parse import urlparse

PROMPT_VERSION = "airtwin-agent-v2"
PROMPT = Path(__file__).with_name("prompts").joinpath("system-v1.txt").read_text(encoding="utf-8")


class TransportHTTPError(RuntimeError):
    """Only exposes a numeric status, never a provider response or credential."""
    def __init__(self, status):
        self.status = int(status)
        super().__init__(f"HTTP request failed ({self.status})")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError("Redirects are disabled for credentialed requests")


def post_json(url, body, headers, timeout=20):
    request = Request(url, json.dumps(body, ensure_ascii=False, allow_nan=False).encode(),
                      {"Content-Type": "application/json", **headers}, method="POST")
    try:
        with build_opener(NoRedirect()).open(request, timeout=timeout) as response:
            raw = response.read(2_000_001)
            if len(raw) > 2_000_000:
                raise ValueError("Response exceeds transport limit")
            return json.loads(raw)
    except HTTPError as exc:
        # Never return a provider's response body: it can contain credentials or prompt data.
        raise TransportHTTPError(exc.code) from None


def tool(name, description, properties, required=()):
    return {"type": "function", "function": {"name": name, "description": description,
        "parameters": {"type": "object", "properties": properties,
                       "required": list(required), "additionalProperties": False}}}


STRING = {"type": "string"}
TOOLS = [
    tool("get_project_context", "读取本次执行固定的场景版本、范围与能力", {}),
    tool("find_compatible_radio_map", "查询同场景版本成功的无线图，仍需检查高度等参数", {}),
    tool("get_mission_context", "读取当前参考航线或同版本最近航线的实际任务、巡检点和参数，不编造坐标", {}),
    tool("plan_inspection", "根据真实巡检上下文和用户修改生成完整航线工作流。确认后自动准备无线图并规划", {
        "overridesJson": STRING, "summary": STRING}, ["overridesJson", "summary"]),
    tool("get_job_details", "读取同项目同场景版本任务的真实状态与输入", {"jobId": STRING}, ["jobId"]),
    tool("get_result_summary", "读取结果中的确定性字段摘要，含字段路径；不下载矩阵", {"jobId": STRING}, ["jobId"]),
    tool("ask_user", "必要信息缺失时提出具体问题并暂停", {"question": STRING}, ["question"]),
    tool("publish_proposal", "预检并保存方案，绝不直接执行计算", {
        "kind": {"type": "string", "enum": ["RADIO_MAP", "FLEET_PLAN", "VALIDATE_SCENE"]},
        "optionsJson": STRING, "summary": STRING}, ["kind", "optionsJson", "summary"]),
    tool("finish_analysis", "只读解释；必须引用已读取的任务证据", {
        "answer": STRING, "evidenceJobIds": {"type": "array", "items": STRING}}, ["answer", "evidenceJobIds"]),
]


class ModelClient:
    """Configurable Chat Completions tool protocol; not coupled to a model name."""
    def __init__(self):
        self.url = os.environ.get("AGENT_MODEL_URL", "")
        self.key = os.environ.get("AGENT_MODEL_KEY", "")
        self.model = os.environ.get("AGENT_MODEL", "")
        parsed = urlparse(self.url)
        if not self.key or not self.model or parsed.scheme != "https" or not parsed.netloc or parsed.username or parsed.password or parsed.query or parsed.fragment:
            raise ValueError("Configure AGENT_MODEL_URL (HTTPS), AGENT_MODEL and AGENT_MODEL_KEY")

    def complete(self, messages):
        body = {"model": self.model, "messages": messages, "tools": TOOLS,
                "tool_choice": "required", "max_tokens": 2500}
        if urlparse(self.url).hostname == "api.deepseek.com":
            # Explicit non-thinking mode: no reasoning_content replay is required.
            # Avoid sending optional OpenAI-only parameters to the provider.
            body["thinking"] = {"type": "disabled"}
        else:
            body["parallel_tool_calls"] = False
        return post_json(self.url, body, {"Authorization": "Bearer " + self.key}, timeout=35)


class Gateway:
    def __init__(self, url, secret):
        self.url = url.rstrip("/")
        self.headers = {"X-AirTwin-Agent-Key": secret}

    def call(self, path, body):
        response = post_json(self.url + "/internal/agent" + path, body, self.headers)
        if response.get("code") != 200:
            # Business errors are bounded server messages, not arbitrary exception traces.
            raise RuntimeError(str(response.get("msg", "Agent gateway rejected request"))[:1000])
        return response.get("data")


def validate_proposal(kind, options, context):
    if not isinstance(options, dict) or "replanContext" in options or "requestKey" in options:
        raise ValueError("Options must be an object without replanContext/requestKey")
    if len(json.dumps(options, allow_nan=False).encode()) > 60000:
        raise ValueError("Proposal too large")
    if kind == "FLEET_PLAN":
        # Import the exact existing engine preflight, not a second set of range constants.
        from fleet_planner import configuration
        configuration({"bounds": context["bounds"]}, {**options,"radioJobId":options.get("radioJobId","pending-radio-dependency")})
        if "radioJobId" not in options:
            from radio_adapter import configuration as radio_configuration
            radio_configuration({"bounds":context["bounds"],"baseStations":context["baseStations"]},
                {"heightsM":options["altitudeLayersM"],"gridResolutionM":options.get("gridResolutionM",10),
                 "includeSectorPower":"sectorActivityFactors" in options or "sectorActivitySchedule" in options})
    elif kind == "RADIO_MAP":
        from radio_adapter import configuration
        configuration({"bounds": context["bounds"], "baseStations": context["baseStations"]}, options)
    elif kind == "VALIDATE_SCENE":
        if options:
            raise ValueError("Scene validation uses empty options")
    else:
        raise ValueError("Unsupported task kind")


def explicit_constraints(request):
    """Deterministic binding of unambiguous user numeric constraints, never file content.
    This supplements model extraction; unknown/ambiguous wording stays with clarification.
    Later explicit replies override earlier constraints.
    """
    rules = {
        "minSinrDb": r"(?:最低\s*SINR|SINR\s*(?:门限|阈值|不低于|至少))\s*(?:为|是|[:：=]|不低于)?\s*([+-]?\d+(?:\.\d+)?)\s*dB",
        "gridResolutionM": r"网格(?:间距|分辨率)?\s*(?:为|是|[:：=])?\s*(\d+(?:\.\d+)?)\s*(?:米|m)",
        "maxDurationSeconds": r"最大(?:时长|规划时长)\s*(?:为|是|[:：=])?\s*(\d+(?:\.\d+)?)\s*(?:秒|s)",
    }
    values = {}
    for text in [request.get("message", ""), *request.get("replies", [])]:
        for field, pattern in rules.items():
            matches = re.findall(pattern, text.replace('−','-'), flags=re.I)
            if matches:
                values[field] = float(matches[-1])
    return values


def run_agent(run, gateway, model, clock=time.monotonic):
    start = clock()
    request = run["request_json"]
    messages = [{"role": "system", "content": PROMPT}, {"role": "user", "content": json.dumps(request, ensure_ascii=False)}]
    evidence = set()
    context = None
    mission = None
    usage = {"prompt_tokens": 0, "completion_tokens": 0}
    model_calls = tool_calls = 0
    trace = []

    def finish(state, answer=None, proposal=None, error=None):
        return {"leaseToken": run["leaseToken"], "state": state, "proposal": proposal,
                "answer": answer, "error": error, "telemetry": {"promptVersion": PROMPT_VERSION,
                "model": getattr(model, "model", "test-fixture"), "usage": usage,
                "modelCalls": model_calls, "toolCalls": tool_calls,
                "elapsedMs": round((clock() - start) * 1000), "trace": trace}}

    for _ in range(6):
        if clock() - start > 65:
            return finish("FAILED", error="Agent execution time budget exceeded")
        response = model.complete(messages)
        model_calls += 1
        for key in usage:
            usage[key] += max(0, int(response.get("usage", {}).get(key, 0)))
        if sum(usage.values()) > 40000:
            return finish("FAILED", error="Agent token budget exceeded")
        message = response["choices"][0]["message"]
        calls = message.get("tool_calls", [])
        if len(calls) != 1:
            messages.append({"role": "user", "content": "每轮必须调用一个已定义工具。"})
            continue
        # Do not forward unrecognised provider metadata into the next request.
        messages.append({"role": "assistant", "content": message.get("content"), "tool_calls": calls})
        call = calls[0]
        name = call["function"]["name"]
        tool_calls += 1
        trace.append({"name": name})
        try:
            arguments = json.loads(call["function"]["arguments"])
            validate_arguments(name, arguments)
            if tool_calls > 12:
                return finish("FAILED", error="Agent tool budget exceeded")
            if name == "get_project_context":
                context = gateway.call(f'/runs/{run["id"]}/tools', {"leaseToken": run["leaseToken"], "name": name, "arguments": arguments})
                result = context
            elif name in ("get_job_details", "get_result_summary", "find_compatible_radio_map", "get_mission_context"):
                if context is None:
                    raise ValueError("Read project context first")
                result = gateway.call(f'/runs/{run["id"]}/tools', {"leaseToken": run["leaseToken"], "name": name, "arguments": arguments})
                if name in ("get_job_details", "get_result_summary"):
                    evidence.add(arguments["jobId"])
                if name == "get_mission_context":
                    mission = result
            elif name == "plan_inspection":
                if context is None or mission is None:
                    raise ValueError("Read project and mission context first")
                overrides = json.loads(arguments["overridesJson"])
                if not isinstance(overrides,dict):
                    raise ValueError("overridesJson must be an object")
                options = {**mission.get("options",{}),**overrides}
                options.update(explicit_constraints(request))
                # Recompute dependencies whenever parameters change; Java chooses an exact compatible map.
                options.pop("radioJobId",None)
                options.pop("replanContext",None)
                options.setdefault("gridResolutionM",10)
                validate_proposal("FLEET_PLAN",options,context)
                return finish("WAITING_CONFIRMATION",answer=arguments["summary"],proposal={
                    "sceneId":run["scene_id"],"sceneVersion":run["scene_version"],"kind":"FLEET_PLAN","options":options})
            elif name == "ask_user":
                return finish("WAITING_INPUT", answer=arguments["question"])
            elif name == "publish_proposal":
                if context is None:
                    raise ValueError("Read project context first")
                options = json.loads(arguments["optionsJson"])
                if arguments["kind"]=="FLEET_PLAN":
                    options.update(explicit_constraints(request))
                    options.setdefault("gridResolutionM",10)
                validate_proposal(arguments["kind"], options, context)
                return finish("WAITING_CONFIRMATION", answer=arguments["summary"], proposal={
                    "sceneId": run["scene_id"], "sceneVersion": run["scene_version"],
                    "kind": arguments["kind"], "options": options})
            elif name == "finish_analysis":
                ids = arguments["evidenceJobIds"]
                if not ids or not set(ids).issubset(evidence):
                    raise ValueError("Analysis must reference job IDs read through tools")
                answer = arguments["answer"] + "\n证据任务：" + ", ".join(ids)
                if len(answer) > 4000:
                    raise ValueError("Answer too long")
                return finish("SUCCEEDED", answer=answer)
            else:
                raise ValueError("Tool not allowed")
        except (ValueError, KeyError, TypeError, RuntimeError) as exc:
            # Invalid model input feeds back into the loop; it never authorizes a write.
            result = {"error": str(exc)[:700], "retryable": True}
            trace[-1]["error"] = result["error"]
        messages.append({"role": "tool", "tool_call_id": call["id"], "content": json.dumps(result, ensure_ascii=False)})
    return finish("FAILED", error="Agent model-call budget exceeded")


def validate_arguments(name, arguments):
    spec = next((t["function"]["parameters"] for t in TOOLS if t["function"]["name"] == name), None)
    if spec is None or not isinstance(arguments, dict):
        raise ValueError("Unknown tool or invalid arguments")
    if set(arguments) - set(spec["properties"]) or set(spec["required"]) - set(arguments):
        raise ValueError("Unexpected or missing tool arguments")
    for key, value in arguments.items():
        field = spec["properties"][key]
        if field["type"] == "string" and (not isinstance(value, str) or not value.strip() or len(value) > (60000 if key in ("optionsJson","overridesJson") else 3500)):
            raise ValueError("Invalid string: " + key)
        if field["type"] == "array" and (not isinstance(value, list) or len(value) > 10 or any(not isinstance(v, str) for v in value)):
            raise ValueError("Invalid evidence list")
        if "enum" in field and value not in field["enum"]:
            raise ValueError("Invalid enum: " + key)
