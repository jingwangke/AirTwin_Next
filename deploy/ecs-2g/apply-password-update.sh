#!/bin/sh
set -eu
bundle_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd /opt/airtwin
test -f .env
test -f compose.yml
docker load -i "$bundle_dir/api-password-update.tar"
python3 - <<'PY'
from pathlib import Path
import re
import shutil
import time
p = Path('compose.yml')
text = p.read_text(encoding='utf-8')
updated, count = re.subn(r'(?m)^(\s*image:\s*)airtwin-server-api:20261206(?:-password1)?\s*$',
                         r'\g<1>airtwin-server-api:20261206-password1', text)
if count != 1:
    raise SystemExit('Expected exactly one AirTwin API image entry; compose.yml was NOT changed.')
shutil.copy2(p, p.with_name('compose.yml.before-password-update-' + str(time.time_ns())))
p.write_text(updated, encoding='utf-8', newline='\n')
PY
docker compose config --quiet
docker compose up -d --no-deps --pull never api
docker compose restart web
web_id=$(docker compose ps -q web)
test -n "$web_id"
docker cp "$bundle_dir/change-password.html" "$web_id:/usr/share/nginx/html/change-password.html"
docker exec "$web_id" chmod 644 /usr/share/nginx/html/change-password.html
printf '\nUpdate installed. Allow the API time to start, then open:\nhttp://localhost:18088/change-password.html\n'
