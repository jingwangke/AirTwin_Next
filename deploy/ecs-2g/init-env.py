"""Create independent server credentials once; never copy the development .env."""
import argparse
import os
from pathlib import Path
import secrets
from urllib.parse import urlsplit

parser = argparse.ArgumentParser()
parser.add_argument("--origin", default="http://localhost:8088")
args = parser.parse_args()
origin = urlsplit(args.origin)
if origin.scheme not in ("http", "https") or not origin.hostname or origin.path not in ("", "/") or origin.query or origin.fragment or origin.username:
    parser.error("--origin must be a complete HTTP(S) origin, without a path or credentials")
path = Path(__file__).resolve().parent / ".env"
values = {name: secrets.token_hex(32) for name in (
    "MYSQL_PASSWORD", "MYSQL_ROOT_PASSWORD", "REDIS_PASSWORD", "TOKEN_SECRET", "WORKER_SECRET"
)}
values.update(BOOTSTRAP_ADMIN_PASSWORD=secrets.token_urlsafe(15),
              ALLOWED_ORIGINS=args.origin.rstrip("/"), WEB_BIND="127.0.0.1", WEB_PORT="8088")
try:
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
except FileExistsError:
    raise SystemExit(".env already exists; credentials were NOT changed.")
with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as out:
    out.write("".join(f"{key}={value}\n" for key, value in values.items()))
print("Created .env. Administrator username: airtwin.")
print("Read BOOTSTRAP_ADMIN_PASSWORD privately in .env; do not share this file.")
