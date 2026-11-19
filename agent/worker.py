"""Single-flight agent worker; scale replicas using Java's SKIP LOCKED claim."""
import json
import os
import signal
import threading
import time
from runtime import Gateway, ModelClient, run_agent, PROMPT_VERSION, TransportHTTPError


def main():
    secret = os.environ.get("AGENT_SECRET", "")
    if len(secret) < 32:
        raise ValueError("AGENT_SECRET must contain at least 32 characters")
    model = ModelClient()  # Fail closed at startup, no fake/offline model fallback.
    gateway = Gateway(os.environ.get("API_URL", "http://api:8080"), secret)
    stopped = threading.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: stopped.set())
    while not stopped.is_set():
        run = None
        try:
            run = gateway.call("/claim", {})
            if run:
                try:
                    checkpoint = run_agent(run, gateway, model)
                except Exception as exc:
                    failure = "Agent provider/runtime failure: " + type(exc).__name__
                    if isinstance(exc, TransportHTTPError):
                        failure += f" (HTTP {exc.status})"
                    checkpoint = {"leaseToken": run["leaseToken"], "state": "FAILED", "proposal": None,
                        "answer": None, "error": failure,
                        "telemetry": {"promptVersion": PROMPT_VERSION, "model": model.model}}
                gateway.call(f'/runs/{run["id"]}/checkpoint', checkpoint)
                print(json.dumps({"event": "agent_checkpoint", "runId": run["id"], "state": checkpoint["state"]}), flush=True)
        except Exception as exc:
            # Never log exception bodies or user messages, keys and lease tokens.
            print(json.dumps({"event": "agent_transport_error", "runId": run["id"] if run else None, "type": type(exc).__name__}), flush=True)
        stopped.wait(1 if run else 3)


if __name__ == "__main__":
    main()
