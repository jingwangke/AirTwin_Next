"""Check Python tool enums against the Java business allowlist, without external calls."""
import re
import sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'agent'))
from runtime import PLATFORM_ACTIONS, PLATFORM_QUERIES
source=(root/'airtwin-api/src/main/java/com/airtwin/web/airtwin/AgentPlatformTools.java').read_text(encoding='utf-8')
for name,expected in [('QUERIES',PLATFORM_QUERIES),('ACTIONS',PLATFORM_ACTIONS)]:
    values=re.search(name+r'=Set\.of\((.*?)\);',source,re.S)
    assert values, name
    actual=re.findall(r'"([a-z_]+)"',values.group(1))
    assert len(expected)==len(set(expected)),name+' duplicate tools'
    assert set(actual)==set(expected),(name,set(actual)^set(expected))
print(f'Catalog parity passed: {len(PLATFORM_QUERIES)} queries, {len(PLATFORM_ACTIONS)} operations')
