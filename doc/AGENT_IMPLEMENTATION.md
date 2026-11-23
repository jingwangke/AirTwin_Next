# AirTwin Agent v1

> Superseded for fleet execution by [Agent workflow v2](AGENT_WORKFLOW_V2.md): a single confirmed mission now automatically prepares its radio dependency and produces audited fleet trajectories. The v1 limitations below are historical and the v2 verification record states the tested scope.

## Architecture and scope

The existing workbench and manual workflows remain available. The header adds an AI assistant dialog with project-scoped history, clarification, exact proposal review, confirmation, cancellation, execution trace and an existing-map result link.

Java owns durable execution state in `at_agent_run` and append-only events in `at_agent_step`. Python owns the bounded model/tool loop; it has no database password or user token. Java claims use `FOR UPDATE SKIP LOCKED`, a dedicated machine secret and a 120-second fenced lease. Expired interpretation attempts may restart (at most three); they never submit compute. After confirmation, job creation and linking commit in one transaction with a stable server-generated request key. Java reconciles compute completion independently of Python.

Each run is a task-scoped conversation, not a general chat session. It supports eight clarification replies. Read-only tools are project context, same-version radio candidates, and same-version job input/status. Final tools ask a question, publish a proposal or finish a source-linked analysis. The exact Python engine configuration functions validate fleet and radio proposals without running a solver. Geometry, radio compatibility and feasibility remain authoritative at submission/execution.

An absent radio map currently requires a separately confirmed RADIO_MAP run, then a FLEET_PLAN run referencing it. Autonomous parameter optimization, automatic multi-stage radio/plan authorization, run comparison, result-metric extraction, RAG, MCP and multi-agent delegation are not implemented. Job analysis reads metadata, errors, input and a bounded deterministic result summary (audit flags, per-UAV arrival/SINR fields with paths), not full result matrices. A source ID proves a job was read; it does not automatically prove every sentence or number. Numerical factuality grading and typed field-level evidence remain necessary before claiming verified explanations.

## Deployment

Keep existing `.env` entries and credentials. Merge the required variables from `agent/.env.example`; generate a dedicated random secret of at least 32 characters. Model IDs are supplied only through environment variables. See [multi-provider configuration](AGENT_MODELS.md) for provider selection, model variables and request/recovery binding. Endpoint URLs must be full HTTPS Chat Completions paths without query, fragment or embedded credentials. Providers must support the configured tool-calling protocol. No fake model fallback is installed.

```powershell
docker compose -f compose.yml -f compose.agent.yml up -d --build
# For native radio calculation, also include -f compose.radio.yml.
```

No model key is supplied by this change and no existing `.env` is overwritten. The agent overlay is opt-in. Without it, `agentEnabled=false` and manual operation remains available. With an unreachable agent worker, queued interpretation expires after 15 minutes; enabled is a configuration flag, not worker readiness. Add worker heartbeat monitoring before operating this at scale.

The optional worker is non-root, read-only, unprivileged, single-flight and resource-limited. Replicas can independently claim interpretation jobs. Tokens are not exposed to the browser. Model inputs contain task text, selected scene station/bounds data and explicitly queried job inputs; review provider data handling before using confidential project data. Logs omit provider bodies, credentials and leases.

## API

All user endpoints are under `/airtwin/projects/{projectId}/agent/runs` and require login and ownership:

- `POST /`: message, sceneId, sceneVersion, optional sourceJobId, requestKey.
- `GET /`: most recent 50 runs.
- `GET /{id}`: state, proposal, response and up to 200 events.
- `POST /{id}/reply`: message; only WAITING_INPUT.
- `POST /{id}/confirm`: proposalHash; additionally requires current job-submit permission.
- `POST /{id}/cancel`: cancels interpretation or requests cancellation of its created compute task.

Internal `/internal/agent/claim` and `/internal/agent/runs/{id}/{tools,checkpoint}` require `X-AirTwin-Agent-Key`; per-run calls also require a valid lease. Neither the compute-worker key nor an ordinary user token grants that authority. Disabled/deleted users are rechecked on internal tool access and confirmation. Scene version changes reject confirmation. Hard constraints are displayed for explicit review; prompt compliance alone is not a security guarantee.

## Limits and recovery

Three active runs per owner; six model calls and twelve local tool calls per interpretation attempt; 40,000 reported tokens per attempt; 65-second pre-call time budget, with a 35-second provider timeout; maximum three claims. These are bounded limits, not a strict provider billing cap. Usage can be lost if a process crashes before its final checkpoint. Cross-attempt usage reservation and provider-side spend limits are needed for stronger accounting. Waiting input/proposals expire after 24 hours. The current browser uses scoped, disposed polling, not SSE.

Interpretation restarts from the saved request after lease loss; clarification and confirmed compute linkage survive restarts. This is not a checkpoint of each internal model token or a resumable SDK graph. Old lease completions are rejected. Cancellation clears interpretation leases; compute cancellation stays pending until the real job reaches a terminal state.

Deleting a project/scene intentionally removes its Agent conversations through foreign-key cascades. Agent job references are logical references; manually deleting an associated terminal compute job may leave an unavailable result link. Backup/retention and reference-aware deletion need additional policy before production operation.

## Verification and evaluation

```powershell
docker build --target build -t airtwin-next-agent-check .
docker build -f agent/Dockerfile -t airtwin-next-agent-runtime .
docker run --rm --network none airtwin-next-agent-runtime python -m unittest -v test_runtime
# Run the existing scripts/test-mybatis.ps1 for mapper contracts.
# Frontend: tsc -b and vite build, using the existing local Node installation.
```

`agent/evaluate.py --output /tmp/agent-eval.json` uses the configured REAL model against ten fixed read-only development scenarios. It reports prompt version, model, usage, trace, elapsed time and outcome. It submits no real compute. Scripted unit tests are regression checks, not model success-rate measurements. Expand to a held-out 30–50-case set with parameter and field-level graders before reporting hiring/demo metrics.

Verified in this implementation session: Java package compilation; 415 mapper contract checks; frontend TypeScript and production build; 16 runtime tests using exact engine preflight. Not yet verified: real-provider behavior, isolated database/API integration, restart/concurrency fault injection and browser interaction. The model key is not configured by this change. Do not interpret build success as production acceptance.
