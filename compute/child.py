"""One disposable process per job; parent enforces wall-time and cancellation."""
import json
import resource
import sys
from pathlib import Path
from radio_limits import LIMITS

#限制资源
folder=Path(sys.argv[1])
job=json.loads((folder/"job.json").read_text(encoding="utf-8"))
memory=(3 if job["kind"]=="RADIO_MAP" else 1)*1024*1024*1024
resource.setrlimit(resource.RLIMIT_AS, (memory,memory))
resource.setrlimit(resource.RLIMIT_CPU,(180,180))
resource.setrlimit(resource.RLIMIT_FSIZE,(LIMITS['maxResultBytes'],LIMITS['maxResultBytes']))

from engine import execute  #先设置资源限制，再导入计算引擎

def progress(value): print(json.dumps({"progress":value}),flush=True)

try:
    data=(folder/"asset.bin").read_bytes() if (folder/"asset.bin").exists() else None
    radio=json.loads((folder/"radio.json").read_text(encoding="utf-8")) if (folder/"radio.json").exists() else None
    result=execute(job,data,progress,radio_dependency=radio)
    encoded=json.dumps(result,ensure_ascii=False,allow_nan=False).encode("utf-8")
    if len(encoded)>LIMITS['maxResultBytes']:
        raise ValueError(f"Result exceeds {LIMITS['maxResultBytes']} bytes; reduce scene complexity")
    (folder/"result.json").write_bytes(encoded)

    print(json.dumps({"done":True}),flush=True)
except Exception as exc:
    print(json.dumps({"error":str(exc)[:900]}),flush=True)
    sys.exit(1)
