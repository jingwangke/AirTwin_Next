# Project and calculation deletion

- The UI fixes record-card flex shrink and collapses IDs/actions under a details control.
- DELETE jobs uses the existing owner check, project lock, terminal-state check and dependency guard. A radio result referenced by a fleet task cannot be removed.
- GET projects/{id}/deletion-summary returns counts only after owner validation.
- DELETE projects/{id} with JSON `{ "confirmation": "exact project name" }` explicitly requests permanent contents deletion. Without a body the old empty-project deletion behavior remains.
- A transaction locks the owned project, verifies the exact name and rejects non-terminal tasks. It removes outgoing job dependencies, jobs (including JSON results), scenes (cascading revisions and revision-asset links), assets (including binary content), then the project. Any foreign-key or other error rolls everything back.
- External incoming dependencies remain protected by foreign keys; they are never silently removed.
- Project and job DELETE controllers use RuoYi operation audit logging.
- Worker scratch files use Python TemporaryDirectory; normal completion cleans them. This endpoint does not scan or delete arbitrary host folders or backups.
- UI updates only after server success. Selected result is cleared; deleted-project workbench unmount aborts its SSE stream; query caches are invalidated/removed.

Verification must use disposable projects for real destructive integration tests. No existing user data is deleted by the development checks.
