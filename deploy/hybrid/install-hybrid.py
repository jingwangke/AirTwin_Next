"""Install the prepared hybrid bundle while preserving server account data."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time
import urllib.request


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--directory', type=Path, default=Path('/opt/airtwin'))
    parser.add_argument('--project', default='airtwin-ecs')
    args = parser.parse_args()
    bundle = Path(__file__).resolve().parent
    directory = args.directory.resolve()
    if not re.fullmatch(r'[a-z0-9][a-z0-9_-]{0,62}', args.project):
        parser.error('Invalid Compose project')
    if not (directory / '.env').is_file() or not (directory / 'compose.yml').is_file():
        raise SystemExit('Existing server installation was not found; refusing to initialize or replace credentials.')
    shared = dict(line.split('=', 1) for line in (bundle / 'shared.env').read_text().splitlines() if line)
    if set(shared) != {'WORKER_SECRET', 'AGENT_SECRET', 'AGENT_METRICS_SECRET'} or any(not re.fullmatch('[0-9a-f]{64}', value) for value in shared.values()):
        raise SystemExit('Invalid machine connection credentials.')
    os.chdir(directory)
    compose = ['docker', 'compose', '-p', args.project]

    def run(command):
        subprocess.run(command, check=True, timeout=1800)

    run(['docker', 'load', '-i', str(bundle / 'server-images.tar')])
    # This script makes a full backup, preserves every target sys_user row and
    # merges business rows transactionally, never replacing an existing project.
    run([sys.executable, str(bundle / 'import-business.py'), str(bundle),
         '--directory', str(directory), '--project', args.project, '--leave-stopped'])
    backup = directory / 'backups' / ('hybrid-config-' + str(time.time_ns()))
    backup.mkdir(parents=True)
    if os.name != 'nt':
        backup.chmod(0o700)
    for name in ('.env', 'compose.override.yml', 'hybrid-models.env', 'change-password.html'):
        if (directory / name).exists():
            shutil.copy2(directory / name, backup / name)
    text = (directory / '.env').read_text(encoding='utf-8')
    for key, value in shared.items():
        pattern = r'(?m)^' + re.escape(key) + r'=[^\r\n]*'
        if re.search(pattern, text):
            text = re.sub(pattern, key + '=' + value, text)
        else:
            text = text.rstrip('\r\n') + '\n' + key + '=' + value + '\n'
    temporary = directory / '.env.hybrid-pending'
    with temporary.open('w', encoding='utf-8', newline='\n') as out:
        out.write(text)
    temporary.chmod(0o600)
    temporary.replace(directory / '.env')
    for source, target in (('compose.override.yml', 'compose.override.yml'),
                           ('hybrid-models.env', 'hybrid-models.env'),
                           ('change-password.html', 'change-password.html')):
        shutil.copyfile(bundle / source, directory / target)
        (directory / target).chmod(0o600 if target.endswith('.env') else 0o644)
    run(compose + ['config', '--quiet'])
    # The local radio Worker replaces the cloud lightweight Worker. It is not
    # enough to hide a previously running container behind a Compose profile.
    run(compose + ['stop', 'worker'])
    run(compose + ['rm', '-f', 'worker'])
    run(compose + ['up', '-d', '--pull', 'never', 'mysql', 'redis', 'api', 'web'])
    # Re-resolve the API container IP even when the web image was already current.
    run(compose + ['restart', 'web'])
    port = '8088'
    for line in text.splitlines():
        if line.startswith('WEB_PORT='):
            port = line.split('=', 1)[1]
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    for attempt in range(60):
        try:
            with opener.open('http://127.0.0.1:' + port + '/spring/health/live', timeout=3) as response:
                if json.load(response).get('status') == 'up':
                    print('Cloud API is ready. Existing AirTwin account passwords were preserved.')
                    print('Next: start the compute SSH tunnel and local cloud-compute Workers on your computer.')
                    return
        except Exception:
            pass
        time.sleep(2)
    raise SystemExit('API is still starting or failed. Run docker compose logs --tail 80 api web; do not delete any volumes.')


if __name__ == '__main__':
    main()
