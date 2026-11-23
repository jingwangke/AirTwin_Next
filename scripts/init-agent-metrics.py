"""Initialize a dedicated scrape-only secret without printing it or changing existing keys."""
import secrets
from pathlib import Path
path=Path(__file__).resolve().parents[1]/'.env'
content=path.read_text(encoding='utf-8-sig')
if not any(line.startswith('AGENT_METRICS_SECRET=') for line in content.splitlines()):
    with path.open('a',encoding='utf-8') as file:file.write('\nAGENT_METRICS_SECRET='+secrets.token_hex(32)+'\n')
print('Dedicated metrics secret is configured; value withheld.')
