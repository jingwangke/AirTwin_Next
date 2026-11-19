# Agent live verification — 2026-11-18

Executed `python scripts/test-agent-live.py` against the local API after recreating the Agent container to reload the corrected provider credential. No credential values were printed.

Verified with the real configured DeepSeek provider:

- Administrator login with captcha retained.
- Temporary project and versioned scene creation.
- Natural-language request to propose VALIDATE_SCENE.
- Duplicate request returns the same Agent run.
- Real model/tool loop reaches WAITING_CONFIRMATION with the expected kind and empty options.
- Proposal confirmation submits a real compute task.
- Duplicate confirmation returns the same compute task.
- Compute task finishes and Java reconciles the Agent run to SUCCEEDED.
- Six recorded execution steps.
- Temporary job, scene and project removed; test login logged out.

This is one real scene-validation smoke test, not a model accuracy benchmark. It does not verify radio calculation, multi-UAV planning, browser interaction, concurrency, restart recovery or broad prompt-injection resistance. Existing business scenes were not used or changed.

## Subsequent browser acceptance

Operated the existing Edge workbench at `http://127.0.0.1:5174/` through its visible controls. Opened AI assistant, submitted a scene-validation request, reviewed the generated proposal, confirmed calculation, observed completion and opened the existing workbench result report. Report: 8,236 buildings and 16 base stations; parsing passed. Closed/reopened the assistant and verified persisted history restoration.

The created validation record is retained in the user's selected project for inspection (job `87a72e82-fc3b-496a-804b-f2d7c06bc03b`, Agent run `646821cd-c6f9-4644-8fc2-8775a97f20a1`). Existing scene configuration and previous calculations were preserved.

Fixed history restoration with cached query data, prevented the historical-run composer from accidentally creating unrelated tasks, retained trace entries during confirmation, and added human-readable proposal parameters and task examples. TypeScript and production build passed. Browser acceptance covers scene validation; radio, fleet planning and failure/recovery scenarios require their own acceptance runs.

Use `scripts/start-agent.ps1` to start the optional Agent services; add `-Radio` when enabling radio on a new deployment. It preserves an already-running radio worker configuration. Frontend startup remains the existing Vite workflow.
