"""Merge a trusted local snapshot without importing system users or credentials.

The target API and compute Worker are stopped during this operation. Existing
projects are kept; UUID collisions cause refusal, not overwrite. All database
inserts run in one transaction. A private full backup is retained on the target.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import tarfile
import time
import uuid

TABLES = ['at_project', 'at_asset', 'at_city_map_entry', 'at_scene', 'at_scene_revision',
          'at_revision_asset', 'at_job', 'at_job_dependency', 'at_agent_conversation',
          'at_agent_run', 'at_agent_step', 'at_agent_span', 'at_agent_budget_call',
          'at_agent_budget_day', 'at_asset_import']


def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest() if hasattr(hashlib, 'file_digest') else _sha_legacy(f)


def _sha_legacy(f):
    h = hashlib.sha256()
    for block in iter(lambda: f.read(1024 * 1024), b''):
        h.update(block)
    return h.hexdigest()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('bundle', type=Path)
    parser.add_argument('--directory', type=Path, default=Path('/opt/airtwin'))
    parser.add_argument('--project', default='airtwin-ecs')
    parser.add_argument('--leave-stopped', action='store_true')
    args = parser.parse_args()
    if not re.fullmatch(r'[a-z0-9][a-z0-9_-]{0,62}', args.project):
        parser.error('Invalid Compose project name')
    bundle, directory = args.bundle.resolve(), args.directory.resolve()
    manifest_path = bundle / 'manifest.json'
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    migration_id = manifest.get('migrationId', '')
    if (manifest.get('formatVersion') != 1 or not re.fullmatch(r'[0-9a-f]{32}', migration_id)
            or set(manifest['counts']) != set(TABLES) or manifest.get('sourceOwnerId') != 1
            or manifest.get('targetOwnerId') != 1):
        raise SystemExit('Unsupported migration manifest or owner mapping.')
    for name, expected in manifest['files'].items():
        if name not in ('business-data.sql', 'artifacts.tar', 'shared.env', 'hybrid-models.env'):
            raise SystemExit('Unexpected payload filename.')
        path = bundle / name
        if path.stat().st_size != expected['bytes'] or sha(path) != expected['sha256']:
            raise SystemExit('Payload integrity check failed: ' + name)
    journal_dir = directory / '.hybrid-migrations'
    journal_dir.mkdir(exist_ok=True)
    journal = journal_dir / (migration_id + '.json')
    if journal.exists():
        if json.loads(journal.read_text())['manifestSha256'] != sha(manifest_path):
            raise SystemExit('This migration ID was used with a different manifest.')
        print('This business snapshot was already imported; no data changed.')
        return
    if shutil.disk_usage(directory).free < 2 * (bundle / 'business-data.sql').stat().st_size + 512 * 1024 * 1024:
        raise SystemExit('Insufficient disk space for a staging database and backup.')
    os.chdir(directory)
    compose = ['docker', 'compose', '-p', args.project]

    def run(command, *, data=None, source=None, output=None):
        result = subprocess.run(command, input=data, stdin=source,
                                stdout=output or subprocess.PIPE, stderr=subprocess.PIPE, timeout=1200)
        if result.returncode:
            # Report only error number and statement line, never SQL text or values.
            mysql_error = re.search(rb'ERROR\s+(\d+)\s+\([A-Z0-9]+\)\s+at line\s+(\d+)', result.stderr)
            detail = (' MySQL error ' + mysql_error[1].decode() + ', statement line ' + mysql_error[2].decode()) if mysql_error else ''
            raise RuntimeError('Docker/database operation failed.' + detail + '; private SQL and credentials were not logged.')
        return result.stdout

    mysql_cmd = compose + ['exec', '-T', 'mysql', 'sh', '-c',
        'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql --binary-mode=1 --default-character-set=utf8mb4 -u root -N -B "$@"', 'sh']

    def query(sql, database='airtwin'):
        return run(mysql_cmd + [database], data=sql.encode('utf-8')).decode('utf-8').strip()

    active_sql = """SELECT (SELECT COUNT(*) FROM at_job WHERE state IN ('QUEUED','RUNNING','CANCEL_REQUESTED'))
       +(SELECT COUNT(*) FROM at_agent_run WHERE state IN ('QUEUED','RUNNING'))
       +(SELECT COUNT(*) FROM at_asset_import WHERE state NOT IN ('SUCCEEDED','FAILED','CANCELLED'));"""
    active = query(active_sql)
    if active != '0':
        raise SystemExit('Cloud tasks are active. Finish/cancel them before importing data.')
    if query("SELECT COUNT(*) FROM sys_user WHERE user_id=1 AND user_name='airtwin';") != '1':
        raise SystemExit('Expected target administrator airtwin (ID 1); explicit owner mapping is required.')
    if query('SELECT MAX(CAST(version AS UNSIGNED)) FROM at_schema_history WHERE success=1;') != manifest['schemaVersion']:
        raise SystemExit('Database schema versions differ; update the API before migration.')
    for table in TABLES:
        actual = query(f"SELECT CONCAT(COLUMN_NAME,':',COLUMN_TYPE,':',IS_NULLABLE) FROM information_schema.columns WHERE table_schema='airtwin' AND table_name='{table}' ORDER BY ORDINAL_POSITION;").splitlines()
        if actual != manifest['schema'][table]:
            raise SystemExit('Schema differs for ' + table)
    # Never export this value. Used only to prove system accounts did not change.
    accounts_before = query('SELECT user_id,SHA2(password,256) FROM sys_user ORDER BY user_id;')
    app_ids = []
    for service in ('api', 'worker', 'agent'):
        app_ids += run(['docker', 'ps', '-q', '--filter', 'label=com.docker.compose.project=' + args.project,
                        '--filter', 'label=com.docker.compose.service=' + service]).decode().split()
    # A stopped API still owns the same persistent artifacts volume. It need
    # not run for an SQL migration; use all containers, not just running ones.
    api_id = run(compose + ['ps', '-a', '-q', 'api']).decode().strip()
    if not api_id:
        raise SystemExit('Target API container is missing. Run docker compose up -d --pull never api, then retry.')
    stamp = str(time.time_ns())
    backup_dir = directory / 'backups' / ('before-hybrid-' + stamp)
    backup_dir.mkdir(parents=True)
    if os.name != 'nt':
        backup_dir.chmod(0o700)
    stage = 'airtwin_migrate_' + uuid.uuid4().hex
    stage_created = False
    succeeded = False
    stopped = False
    try:
        if app_ids:
            stopped = True
            run(['docker', 'stop', '--time', '30', *app_ids])
        # A second check closes the race with a task submitted before API stop.
        if query(active_sql) != '0':
            raise RuntimeError('A cloud job started during migration preparation; import cancelled.')
        print('Creating private pre-migration database and artifact backup...', flush=True)
        dump_cmd = compose + ['exec', '-T', 'mysql', 'sh', '-c',
            'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump -u root --single-transaction --quick --hex-blob '
            '--no-tablespaces --set-gtid-purged=OFF --skip-add-locks --skip-comments airtwin']
        with (backup_dir / 'database.sql').open('xb') as out:
            run(dump_cmd, output=out)
        (backup_dir / 'database.sql').chmod(0o600)
        backup_files = backup_dir / 'artifacts'
        backup_files.mkdir()
        run(['docker', 'cp', api_id + ':/app/runtime/uploads/.', str(backup_files)])
        for name in ('.env', 'compose.yml', 'compose.override.yml', 'hybrid-models.env'):
            if (directory / name).exists():
                shutil.copy2(directory / name, backup_dir / name)

        incoming = backup_dir / 'incoming-artifacts'
        incoming.mkdir()
        with tarfile.open(bundle / 'artifacts.tar') as archive:
            seen = set()
            for member in archive:
                path = PurePosixPath(member.name)
                if (not member.isfile() or path.is_absolute() or '..' in path.parts or '\\' in member.name
                        or member.name not in manifest['artifactFiles'] or member.name in seen):
                    raise RuntimeError('Unsafe or unexpected artifact archive entry.')
                seen.add(member.name)
                target = incoming.joinpath(*path.parts)
                target.parent.mkdir(parents=True, exist_ok=True)
                with archive.extractfile(member) as src, target.open('xb') as out:
                    shutil.copyfileobj(src, out)
                expected = manifest['artifactFiles'][member.name]
                if target.stat().st_size != expected['bytes'] or sha(target) != expected['sha256']:
                    raise RuntimeError('Artifact integrity mismatch.')
                existing = backup_files.joinpath(*path.parts)
                if existing.exists() and sha(existing) != expected['sha256']:
                    raise RuntimeError('An existing target artifact has different contents; no overwrite allowed.')
            if seen != set(manifest['artifactFiles']):
                raise RuntimeError('Missing artifact archive entries.')
        query('CREATE DATABASE `' + stage + '` CHARACTER SET utf8mb4;')
        stage_created = True
        query(''.join(f'CREATE TABLE `{stage}`.`{t}` LIKE `airtwin`.`{t}`;' for t in TABLES))
        print('Loading business snapshot into an isolated staging database...', flush=True)
        with (bundle / 'business-data.sql').open('rb') as data:
            run(mysql_cmd + [stage], source=data)
        for table in TABLES:
            if int(query(f'SELECT COUNT(*) FROM `{stage}`.`{table}`;')) != manifest['counts'][table]:
                raise RuntimeError('Staging row count differs for ' + table)
        for table in ('at_project', 'at_asset', 'at_scene', 'at_job', 'at_agent_conversation', 'at_agent_run'):
            if query(f'SELECT COUNT(*) FROM airtwin.`{table}` t JOIN `{stage}`.`{table}` s ON t.id=s.id;') != '0':
                raise RuntimeError('Target UUID collision in ' + table + '; existing records were not overwritten.')
        sql = ['SET time_zone=\'+00:00\'; START TRANSACTION;']
        for table in TABLES:
            columns = query(f"SELECT COLUMN_NAME FROM information_schema.columns WHERE table_schema='airtwin' AND table_name='{table}' ORDER BY ORDINAL_POSITION;").splitlines()
            if table == 'at_agent_step':
                columns.remove('id')  # Target owns auto-increment IDs; no external step-ID foreign keys.
            names = ','.join('`' + name + '`' for name in columns)
            statement = f'INSERT INTO airtwin.`{table}` ({names}) SELECT {names} FROM `{stage}`.`{table}` AS incoming_rows'
            if table == 'at_agent_budget_day':
                statement += ' WHERE TRUE ON DUPLICATE KEY UPDATE calls=at_agent_budget_day.calls+VALUES(calls),tokens=at_agent_budget_day.tokens+VALUES(tokens)'
            if table == 'at_agent_step':
                statement += ' ORDER BY id'
            sql.append(statement + ';')
        sql.append('COMMIT;')
        if manifest['artifactFiles']:
            run(['docker', 'cp', str(incoming) + '/.', api_id + ':/app/runtime/uploads/'])
            inspected = json.loads(run(['docker', 'inspect', api_id]))[0]
            mount = next(m for m in inspected['Mounts'] if m['Destination'] == '/app/runtime/uploads')
            if mount['Type'] != 'volume':
                raise RuntimeError('Expected a named artifacts volume.')
            run(['docker', 'run', '--rm', '--network', 'none', '--user', '0', '--mount',
                 'type=volume,source=' + mount['Name'] + ',target=/data', 'airtwin-server-worker:20261206',
                 'python', '-c', 'import os\nfor root,dirs,files in os.walk("/data"):\n os.chown(root,10001,10001)\n for name in files: os.chown(os.path.join(root,name),10001,10001)'])
        print('Merging verified business rows in one transaction...', flush=True)
        query('\n'.join(sql))
        if query('SELECT user_id,SHA2(password,256) FROM sys_user ORDER BY user_id;') != accounts_before:
            raise RuntimeError('Target account verification failed; inspect the private backup before continuing.')
        journal.write_text(json.dumps({'manifestSha256': sha(manifest_path), 'sourceCounts': manifest['counts'],
                                      'backup': str(backup_dir), 'accountsPreserved': True}, indent=2), encoding='utf-8')
        succeeded = True
        print('Business data imported. Existing target projects and ALL target user passwords preserved.')
        print('Private pre-migration backup: ' + str(backup_dir))
    finally:
        try:
            if stage_created:
                query('DROP DATABASE `' + stage + '`;')
        finally:
            if stopped and (not args.leave_stopped or not succeeded):
                run(['docker', 'start', *app_ids])
    if not succeeded:
        raise RuntimeError('Migration did not complete.')


if __name__ == '__main__':
    main()
