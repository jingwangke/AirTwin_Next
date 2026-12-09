"""Export only AirTwin business data and explicitly selected Agent configuration.

No system users, password hashes, login sessions or database credentials are exported.
Run on the development computer while Docker Desktop is running.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import secrets
import subprocess
import tarfile
import uuid

TABLES = [
    'at_project', 'at_asset', 'at_city_map_entry', 'at_scene', 'at_scene_revision',
    'at_revision_asset', 'at_job', 'at_job_dependency', 'at_agent_conversation',
    'at_agent_run', 'at_agent_step', 'at_agent_span', 'at_agent_budget_call',
    'at_agent_budget_day', 'at_asset_import',
]
SECRET_NAMES = ('WORKER_SECRET', 'AGENT_SECRET', 'AGENT_METRICS_SECRET')


def run(args, *, data=None, output=None):
    result = subprocess.run(args, input=data, stdout=output or subprocess.PIPE,
                            stderr=subprocess.PIPE, timeout=240)
    if result.returncode:
        raise RuntimeError('Docker operation failed; private output was not logged.')
    return result.stdout


def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--server-dir', type=Path, required=True)
    parser.add_argument('--workers-dir', type=Path, required=True)
    args = parser.parse_args()
    source = Path(__file__).resolve().parents[2]
    os.chdir(source)
    server, workers = args.server_dir.resolve(), args.workers_dir.resolve()
    server.mkdir(parents=True, exist_ok=True)
    workers.mkdir(parents=True, exist_ok=True)
    if (server / 'manifest.json').exists():
        raise SystemExit('An export already exists; choose a fresh output folder to preserve the snapshot.')
    compose = ['docker', 'compose', '-p', 'airtwin-next', '-f', 'compose.yml']
    api_id = run(compose + ['ps', '-q', 'api']).decode().strip()
    mysql_id = run(compose + ['ps', '-q', 'mysql']).decode().strip()
    if not api_id or not mysql_id:
        raise SystemExit('The local AirTwin API and MySQL must be running.')
    api = json.loads(run(['docker', 'inspect', api_id]))[0]
    environment = dict(item.split('=', 1) for item in api['Config']['Env'] if '=' in item)
    models = {k: v for k, v in environment.items() if k.startswith('AGENT_') and k not in SECRET_NAMES}
    if models.get('AGENT_MODELS_JSON', '').strip():
        models['AGENT_MODELS_JSON'] = json.dumps(json.loads(models['AGENT_MODELS_JSON']), ensure_ascii=False, separators=(',', ':'))
    for key, value in models.items():
        if '\n' in value or '\r' in value:
            raise SystemExit('Agent configuration contains unsupported multiline value: ' + key)
    shared = {key: secrets.token_hex(32) for key in SECRET_NAMES}
    for path, values in ((server / 'shared.env', shared), (workers / '.env', shared),
                         (server / 'hybrid-models.env', models), (workers / 'hybrid-models.env', models)):
        with path.open('x', encoding='utf-8', newline='\n') as f:
            f.write(''.join(key + '=' + value + '\n' for key, value in sorted(values.items())))
        path.chmod(0o600)

    def query(sql):
        command = compose + ['exec', '-T', 'mysql', 'sh', '-c',
            'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -u root -D airtwin -N -B']
        return run(command, data=sql.encode()).decode().strip()

    active_sql = """SELECT (SELECT COUNT(*) FROM at_job WHERE state IN ('QUEUED','RUNNING','CANCEL_REQUESTED'))
      +(SELECT COUNT(*) FROM at_agent_run WHERE state IN ('QUEUED','RUNNING'))
      +(SELECT COUNT(*) FROM at_asset_import WHERE state NOT IN ('SUCCEEDED','FAILED','CANCELLED'));"""
    if query(active_sql) != '0':
        raise SystemExit('Local tasks are active. Wait for completion before taking a migration snapshot.')
    # Freeze the application only for the snapshot. Starting these exact IDs
    # afterwards preserves the original radio/Agent configuration.
    running = []
    for service in ('api', 'worker', 'agent'):
        running += run(['docker', 'ps', '-q', '--filter', 'label=com.docker.compose.project=airtwin-next',
                        '--filter', 'label=com.docker.compose.service=' + service]).decode().split()
    stopped = False
    try:
        stopped = True
        run(['docker', 'stop', '--time', '30', *running])
        if query(active_sql) != '0':
            raise RuntimeError('A task started during snapshot preparation; export cancelled.')
        owner_queries = ["SELECT COUNT(*) FROM at_project WHERE owner_id<>1",
                         "SELECT COUNT(*) FROM at_scene_revision WHERE created_by<>1",
                         "SELECT COUNT(*) FROM at_job WHERE created_by<>1"]
        owner_queries += [f'SELECT COUNT(*) FROM `{table}` WHERE owner_id<>1' for table in
                          ('at_agent_conversation', 'at_agent_run', 'at_agent_budget_call', 'at_agent_budget_day', 'at_asset_import')]
        if any(value != '0' for value in query(';'.join(owner_queries) + ';').splitlines()):
            raise RuntimeError('This exporter requires explicit owner mapping for non-administrator projects.')
        counts = {table: int(query(f'SELECT COUNT(*) FROM `{table}`;')) for table in TABLES}
        schema = {}
        for table in TABLES:
            schema[table] = query(f"SELECT CONCAT(COLUMN_NAME,':',COLUMN_TYPE,':',IS_NULLABLE) FROM information_schema.columns WHERE table_schema='airtwin' AND table_name='{table}' ORDER BY ORDINAL_POSITION;").splitlines()
        dump = server / 'business-data.sql'
        dump_args = compose + ['exec', '-T', 'mysql', 'sh', '-c',
            'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump -u root --single-transaction --quick --hex-blob '
            '--no-create-info --skip-triggers --skip-add-locks --skip-disable-keys --skip-comments '
            '--complete-insert --skip-extended-insert --no-tablespaces --set-gtid-purged=OFF '
            '--column-statistics=0 airtwin "$@"', 'sh', *TABLES]
        with dump.open('xb') as stream:
            run(dump_args, output=stream)
        dump.chmod(0o600)
        artifacts = server / 'source-artifacts'
        artifacts.mkdir()
        run(['docker', 'cp', api_id + ':/app/runtime/uploads/.', str(artifacts)])
        files = {}
        with tarfile.open(server / 'artifacts.tar', 'w') as archive:
            for file in sorted(artifacts.rglob('*')):
                if file.is_symlink():
                    raise RuntimeError('Symbolic links are not permitted in migration artifacts.')
                if file.is_file():
                    name = file.relative_to(artifacts).as_posix()
                    files[name] = {'sha256': digest(file), 'bytes': file.stat().st_size}
                    archive.add(file, arcname=name, recursive=False)
        manifest = {'formatVersion': 1, 'migrationId': uuid.uuid4().hex, 'sourceOwnerId': 1,
                    'targetOwnerId': 1, 'schemaVersion': query('SELECT MAX(CAST(version AS UNSIGNED)) FROM at_schema_history WHERE success=1;'),
                    'counts': counts, 'schema': schema, 'artifactFiles': files,
                    'files': {name: {'sha256': digest(server / name), 'bytes': (server / name).stat().st_size}
                              for name in ('business-data.sql', 'artifacts.tar', 'shared.env', 'hybrid-models.env')}}
        (server / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
        print('Exported business data; system accounts and database credentials excluded.')
        print(json.dumps({'counts': counts, 'artifactFiles': len(files), 'sqlMiB': round(dump.stat().st_size / 1048576, 1)}, ensure_ascii=False))
    finally:
        if stopped:
            run(['docker', 'start', *running])
            print('Original local AirTwin containers restarted with their existing configuration.')


if __name__ == '__main__':
    main()
