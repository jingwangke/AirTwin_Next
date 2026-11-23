"""Pull worker: has no database credentials or host port; communicates through a lease-scoped API."""
"""Pull模式：Worker主动请求任务，Push模式：JobService主动向Worker推送任务"""
import json
import os
import tempfile
import time
import urllib.request
import uuid
import random
from pathlib import Path
from process_runner import compute_input, supervise
from radio_limits import LIMITS

BASE=os.environ.get("API_URL","http://api:8080").rstrip("/")
SECRET=os.environ["WORKER_SECRET"]
WORKER_ID=str(uuid.uuid4())
RADIO_ENABLED=os.environ.get("AIRTWIN_RADIO_ENABLED", "false").lower()=="true"
if len(SECRET)<32: raise RuntimeError("WORKER_SECRET must be at least 32 characters")

#Worker封装的一个HTTP请求工具
def api(path,body=None,lease=None,binary=False):
    headers={"X-AirTwin-Worker-Key":SECRET,"X-AirTwin-Worker-Id":WORKER_ID}
    if RADIO_ENABLED: headers["X-AirTwin-Radio-Capable"]="true"
    if lease: headers["X-AirTwin-Lease"]=lease
    data=None if body is None else json.dumps(body,allow_nan=False).encode()
    #请求携带的数据使用JSON格式
    if data is not None: headers["Content-Type"]="application/json"
    #urllib.request.Request:如果data=None为GET，不为None为POST
    req=urllib.request.Request(BASE+"/internal/worker"+path,data=data,headers=headers)
    with urllib.request.urlopen(req,timeout=30) as response: raw=response.read(LIMITS["maxResultBytes"]+1_000_001)
    if len(raw)>LIMITS["maxResultBytes"]+1_000_000: raise RuntimeError("Oversized API response")
    if binary: return raw
    result=json.loads(raw)
    if result.get("code")!=200: raise RuntimeError(f"Worker API rejected request ({result.get('code')})")
    return result.get("data",{})

def run(job):
    #取任务ID和租约
    job_id,lease=job["id"],job["leaseToken"]
    state,result,error="FAILED",None,"Compute process failed"
    with tempfile.TemporaryDirectory(prefix="airtwin-job-") as work:
        folder=Path(work)
        (folder/"job.json").write_text(json.dumps(compute_input(job),allow_nan=False),encoding="utf-8")
        if job["snapshot"]["document"].get("buildingAssetId"):
            (folder/"asset.bin").write_bytes(api(f"/jobs/{job_id}/asset",lease=lease,binary=True))
        if job["kind"]=="FLEET_PLAN":
            (folder/"radio.json").write_bytes(api(f"/jobs/{job_id}/radio",lease=lease,binary=True))
        #lambda是Python中创建匿名函数的一种方式，匿名函数就是不需要单独定义函数名的函数
        state,result,error=supervise(folder,lambda progress: api(
            f"/jobs/{job_id}/heartbeat",{"leaseToken":lease,"progress":progress}))
        api(f"/jobs/{job_id}/complete",{"leaseToken":lease,"state":state,"result":result,"error":error})
    print(f"job={job_id} state={state}",flush=True)

if __name__=="__main__":
    retry_delay=1.0
    while True:
        try:
            job=api("/claim",{})
            retry_delay=1.0
            if job: run(job)
            else: time.sleep(random.uniform(0.8,1.5))
        except Exception as exc:
            # No credentials, tokens, or full input payloads in logs. Lease expiry recovers interrupted jobs.
            print(f"worker retry: {type(exc).__name__}",flush=True)
            time.sleep(random.uniform(retry_delay,retry_delay*1.5))
            retry_delay=min(15.0,retry_delay*2)
