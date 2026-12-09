AirTwin: 2-core / 2-GiB ECS deployment

This is a new installation of AirTwin_Next. Development database contents,
uploaded assets and .env credentials are not included.

Server prerequisites: Ubuntu 22.04 x86_64, Docker + Compose v2, 2-GiB Swap.
First import mysql:8.4 and redis:7.4-alpine from mysql-redis.tar.

Extract this package into /opt/airtwin. Then run in that directory:
  docker load -i airtwin-app-images.tar
  python3 init-env.py
  docker compose config --quiet
  docker compose up -d --pull never
  docker compose ps
  curl -f http://127.0.0.1:8088/spring/health/live

First boot creates a fresh MySQL database and applies Flyway migrations.
Allow several minutes before checking readiness. Check failures with:
  docker compose logs --tail 80 api mysql worker web

Local access is through an encrypted SSH tunnel. In a Windows PowerShell
window on your own computer (keep it open):
  ssh -N -L 8088:127.0.0.1:8088 root@SERVER_PUBLIC_IP
Then open http://localhost:8088 in your local browser.
SSH port 22 must be reachable from your IP in the ECS security group.
Login username: airtwin. To view the initial password privately on server:
  grep '^BOOTSTRAP_ADMIN_PASSWORD=' .env
Do not send screenshots that include this password.
For public access, configure a domain and HTTPS before opening web access.
MySQL, Redis, Java API and Worker have no public ports in this deployment.

This is a small-user trial configuration, not a capacity guarantee.
Lightweight Python Worker is single-concurrency with a 512-MiB memory cap.
Radio/Sionna and Agent are disabled. Large compute jobs may exceed limits.
Uploads are limited to 32 MB per file and 100,000,000 bytes per project.
Memory is constrained for Java, MySQL and Redis; disk logs are rotated.
Inspect resource usage with: docker stats --no-stream

Stopping: docker compose stop
Starting: docker compose up -d --pull never
Stopping containers does NOT stop ECS billing.
Persistent data lives in Docker volumes. Never run docker compose down -v.
Back up the database and uploaded assets before upgrades or server release.
