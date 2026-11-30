"""Trusted deployment catalog; run requests contain IDs, never caller-supplied URLs/keys."""
import json
import os
import re
from pathlib import Path
from urllib.parse import urlparse


def profiles():
    configured = os.environ.get('AGENT_MODELS_JSON', '').strip()
    path = Path(__file__).with_name('models.json')
    if not path.exists():
        path = Path(__file__).resolve().parents[1] / 'airtwin-api/src/main/resources/agent-models.json'
    rows = json.loads(configured or path.read_text(encoding='utf-8'))
    if not isinstance(rows, list) or not 1 <= len(rows) <= 32:
        raise ValueError('Invalid Agent model catalog')
    ids = set()
    for row in rows:
        if not re.fullmatch(r'[a-z0-9_-]{1,40}', row.get('id', '')) or row['id'] in ids:
            raise ValueError('Invalid Agent model catalog')
        ids.add(row['id'])
        for field in ('modelEnv', 'urlEnv', 'keyEnv'):
            if not re.fullmatch(r'AGENT_[A-Z0-9_]{1,80}', row.get(field, '')):
                raise ValueError('Invalid Agent model environment reference')
        if row.get('tokenParameter') not in ('max_tokens', 'max_completion_tokens'):
            raise ValueError('Invalid Agent token parameter')
    return rows


def resolve(profile='default', binding=None):
    row = next((row for row in profiles() if row['id'] == profile), None)
    if not row:
        raise ValueError('Agent model profile unavailable')
    resolved = {name: os.environ.get(row[name+'Env'], '' if name == 'model' else row.get(name, '')).strip() for name in ('model', 'url')}
    parsed = urlparse(resolved['url'])
    key = os.environ.get(row['keyEnv'], '').strip()
    if not key or not resolved['model'] or parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError('Agent model configuration unavailable')
    pinned = {'id': row['id'], 'provider': row['provider'], **resolved,
              'tokenParameter': row['tokenParameter'], 'options': row.get('options', {})}
    if binding is not None and pinned != binding:
        raise ValueError('Pinned Agent model configuration changed')
    return {**pinned, 'key': key}
