"""Pull worker: has no database credentials or host port; communicates through a lease-scoped API."""
import json
import os
import tempfile
import time
import urllib.request
from pathlib import Path
from process_runner import compute_input, supervise
from radio_limits import LIMITS

BASE=os.environ.get("API_URL","http://api:8080").rstrip("/")
SECRET=os.environ["WORKER_SECRET"]
RADIO_ENABLED=os.environ.get("AIRTWIN_RADIO_ENABLED", "false").lower()=="true"
if len(SECRET)<32: raise RuntimeError("WORKER_SECRET must be at least 32 characters")

def api(path,body=None,lease=None,binary=False):
    headers={"X-AirTwin-Worker-Key":SECRET}
    if RADIO_ENABLED: headers["X-AirTwin-Radio-Capable"]="true"
    if lease: headers["X-AirTwin-Lease"]=lease
    data=None if body is None else json.dumps(body,allow_nan=False).encode()
    if data is not None: headers["Content-Type"]="application/json"
    req=urllib.request.Request(BASE+"/internal/worker"+path,data=data,headers=headers)
    with urllib.request.urlopen(req,timeout=30) as response: raw=response.read(LIMITS["maxResultBytes"]+1_000_001)
    if len(raw)>LIMITS["maxResultBytes"]+1_000_000: raise RuntimeError("Oversized API response")
    if binary: return raw
    result=json.loads(raw)
    if result.get("code")!=200: raise RuntimeError(f"Worker API rejected request ({result.get('code')})")
    return result.get("data",{})

def run(job):
    # 取任务ID和租约
    job_id,lease=job["id"],job["leaseToken"]
    state,result,error="FAILED",None,"Compute process failed"
    with tempfile.TemporaryDirectory(prefix="airtwin-job-") as work:
        folder=Path(work)
        (folder/"job.json").write_text(json.dumps(compute_input(job),allow_nan=False),encoding="utf-8")
        if job["snapshot"]["document"].get("buildingAssetId"):
            (folder/"asset.bin").write_bytes(api(f"/jobs/{job_id}/asset",lease=lease,binary=True))
        if job["kind"]=="FLEET_PLAN":
            (folder/"radio.json").write_bytes(api(f"/jobs/{job_id}/radio",lease=lease,binary=True))
        state,result,error=supervise(folder,lambda progress: api(
            f"/jobs/{job_id}/heartbeat",{"leaseToken":lease,"progress":progress}))
        api(f"/jobs/{job_id}/complete",{"leaseToken":lease,"state":state,"result":result,"error":error})
    print(f"job={job_id} state={state}",flush=True)

if __name__=="__main__":
    while True:
        try:
            job=api("/claim",{})
            if job: run(job)
            else: time.sleep(1)
        except Exception as exc:
            # No credentials, tokens, or full input payloads in logs. Lease expiry recovers interrupted jobs.
            print(f"worker retry: {type(exc).__name__}",flush=True)
            time.sleep(3)
