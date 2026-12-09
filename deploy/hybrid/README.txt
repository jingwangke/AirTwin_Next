AirTwin full feature deployment: cloud platform + local compute

This package deploys the CURRENT AirTwin_Next feature set, including real
Radio Map, fleet planning, Agent and existing project data. It does not claim
that unimplemented legacy prototype algorithms have been implemented.

Cloud: MySQL, Redis, Java API, static frontend. Cloud account passwords stay
unchanged. API internal port 18080 binds only to server loopback, never public.
Local computer: Sionna radio/planning Worker, Agent, Prometheus. These are a
separate Docker project from the original airtwin-next development services.
AI calls use the same configured model providers as the local deployment;
provider usage may incur the existing model provider's fees.

PRIVATE CONTENT: server bundle and local Worker folder contain project data,
conversation history, model API keys and independent machine credentials.
Upload only via SCP to your own server. Do not send to chat, publish or commit.
No local system user rows, database passwords or login sessions are imported.

SERVER INSTALLATION
1. Upload airtwin-hybrid-server.tar.gz to /root using SCP.
2. On server:
   mkdir -p /root/airtwin-hybrid
   tar -xf /root/airtwin-hybrid-server.tar.gz -C /root/airtwin-hybrid
   python3 /root/airtwin-hybrid/install-hybrid.py
3. Installer creates a private backup in /opt/airtwin/backups, verifies hashes
   and schema compatibility, refuses UUID conflicts, merges business data in
   one transaction, and preserves every target user and password hash.
   It keeps existing projects. Duplicate imports are skipped via a journal.
4. Database tasks must be idle before installation. Database snapshot contains
   project/scene versions, assets, map tiles, job results/dependencies, Agent
   conversations/steps/spans and budgets. Live Worker leases are not copied.
5. Existing .env database credentials and the password you just changed stay
   unchanged. Only machine Worker/Agent/metrics credentials are updated.

LOCAL COMPUTER
Keep the original web SSH tunnel on port 18088 running.
In another PowerShell window, run this folder's start-compute-tunnel.ps1:
   powershell -ExecutionPolicy Bypass -File .\start-compute-tunnel.ps1
Enter ECS root SSH password when prompted; keep that window open.
This opens localhost:18089 -> server localhost:18080 through SSH.
In a third PowerShell window, run:
   powershell -ExecutionPolicy Bypass -File .\start-cloud-workers.ps1
Then open http://localhost:18088 and log in using the SAME server account.
Local metrics: http://localhost:19290 (source counters are not migrated).

USAGE AND LIMITS
Select the migrated project; its regions and records should be visible.
The new server receives task requests; local Workers pull tasks, calculate
and send results back. No public internal API or local compute port is needed.
If the local computer, Docker or SSH tunnel is off, cloud browsing still works,
but new compute/Agent tasks cannot execute until Workers reconnect. Tasks may
time out according to existing queue deadlines; they do not run offline forever.
Completed results and data remain in the cloud database.
Large map imports still need cloud API memory; this is not a 2-GiB capacity guarantee.

Stopping local cloud Workers:
   docker compose -f compose.workers.yml stop
Do NOT use down -v. Starting/stopping local Workers does not stop ECS billing.
To restart cloud after reboot: docker compose up -d --pull never
The installed compose.override.yml disables the old cloud compute Worker by
default. Do not enable the cloud-worker-disabled profile.

ROLLBACK
Before rollback, stop submissions and local cloud Workers. Private backups
include database.sql, artifacts and previous config. Config rollback alone
does not remove imported projects or restore database state. Restoring the
entire SQL overwrites newer changes and must be done only deliberately after
backing up the current state. No automatic destructive database restore is provided.
