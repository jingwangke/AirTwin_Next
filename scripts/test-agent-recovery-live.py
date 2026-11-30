"""Destructive-to-worker fault injection, disposable data only.
Briefly kills/restarts the local Agent container after a durable tool boundary.
Does not stop compute workers or delete existing business data.
"""
import json
import subprocess
import time
import uuid
from pathlib import Path
from urllib.request import Request,urlopen
from urllib.error import HTTPError

ROOT=Path(__file__).resolve().parents[1]
settings=dict(line.split('=',1) for line in ROOT.joinpath('.env').read_text(encoding='utf-8-sig').splitlines() if '=' in line and not line.startswith('#'))
token='';project=None;name='agent-recovery-'+uuid.uuid4().hex[:8];checks=0
compose=['docker','compose','-f','compose.yml','-f','compose.radio.yml','-f','compose.agent.yml']
def docker(*args):subprocess.run(compose+list(args),cwd=ROOT,check=True,capture_output=True,text=True)
def api(path,body=None,method=None,anonymous=False):
    request=Request('http://127.0.0.1:18080'+path,None if body is None else json.dumps(body).encode(),{'Content-Type':'application/json',**({'Authorization':'Bearer '+token} if token and not anonymous else {})},method=method or ('POST' if body is not None else 'GET'))
    with urlopen(request,timeout=30) as response:result=json.load(response)
    if not anonymous and result.get('code',200)!=200:raise RuntimeError(str(result.get('code'))+' '+str(result.get('msg'))[:250])
    return result
def check(condition,label):
    global checks
    assert condition,label
    checks+=1;print('PASS '+label,flush=True)
try:
    for attempt in range(60):
        try:api('/health/live');break
        except Exception:
            if attempt==59:raise
            time.sleep(1)
    captcha=api('/captchaImage')
    raw=subprocess.run(['docker','compose','exec','-T','redis','sh','-c','REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli --raw GET "$1"','sh','captcha_codes:'+captcha['uuid']],cwd=ROOT,capture_output=True,text=True,check=True).stdout.strip().strip('"')
    token=api('/login',{'username':settings.get('BOOTSTRAP_ADMIN_USERNAME','airtwin'),'password':settings['BOOTSTRAP_ADMIN_PASSWORD'],'uuid':captcha['uuid'],'code':raw})['token']
    listing=api('/airtwin/projects?size=100')
    for p in listing.get('data',listing)['rows']:
        active=api('/airtwin/projects/'+p['id']+'/agent/runs')['data']
        check(not any(r['state'] in ('QUEUED','RUNNING') for r in active),'no active visible user analysis before fault injection')
    project=api('/airtwin/projects',{'name':name})['data']['id'];root='/airtwin/projects/'+project
    scene=api(root+'/scenes',json.loads(ROOT.joinpath('doc/scene-example.json').read_text(encoding='utf-8-sig')))['data']['id']
    run=api(root+'/agent/runs',{'message':'只校验当前场景，先使用 get_project_context 读取真实场景，再生成 VALIDATE_SCENE 方案，options 为 {}。','sceneId':scene,'sceneVersion':1,'requestKey':uuid.uuid4().hex})['data']['id'];path=root+'/agent/runs/'+run
    before=None
    for _ in range(250):
        before=api(path)['data']
        spans=before['observability']['spans']
        if before['state']=='RUNNING' and any(s['kind']=='tool_call' and s['status']=='SUCCEEDED' for s in spans):break
        if before['state'] not in ('QUEUED','RUNNING'):raise AssertionError('Model finished before fault boundary; retry this test')
        time.sleep(.1)
    check(before['observability']['recovery']['checkpointSeq']>0,'tool boundary persisted before process kill')
    docker('kill','-s','SIGKILL','agent');docker('up','-d','--no-deps','agent')
    print('Waiting for fenced lease expiry and checkpoint recovery (up to 180 seconds)...',flush=True)
    for _ in range(90):
        recovered=api(path)['data']
        if recovered['state'] not in ('QUEUED','RUNNING'):break
        time.sleep(2)
    check(recovered['state']=='WAITING_CONFIRMATION','restarted Agent resumed and produced a real proposal')
    check(recovered['attempts']>=2,'database lease reclaimed by a new worker attempt')
    spans=recovered['observability']['spans']
    check(sum(s['name']=='get_project_context' for s in spans)==1,'completed context tool was not replayed')
    check(recovered['observability']['usage']['inputTokens']>=before['observability']['usage']['inputTokens'],'token budget survived restart')
    check('runtime_json' not in recovered and 'lease_token' not in recovered,'internal prompts/checkpoints/leases are not exposed in public run API')
    confirmed=api(path+'/confirm',{'proposalHash':recovered['proposal_hash']})['data'];job=confirmed['job_id']
    check(api(path+'/confirm',{'proposalHash':recovered['proposal_hash']})['data']['job_id']==job,'confirmation after recovery submits exactly one job')
    for _ in range(60):
        outcome=api(path)['data']
        if outcome['state'] in ('SUCCEEDED','FAILED','CANCELLED'):break
        time.sleep(1)
    check(outcome['state']=='SUCCEEDED','resumed workflow completed a real compute job')
    check(any(s['kind']=='wait_job' and s['status']=='SUCCEEDED' for s in outcome['observability']['spans']),'compute wait span persisted and finished')
    health=api('/actuator/health');check(health['components']['agentWorker']['status']=='UP','Actuator includes actual Agent heartbeat')
    names=api('/actuator/metrics')['names']
    check(all(n in names for n in ['agent_runs_total','agent_step_latency','agent_tokens','agent_cost','agent_worker_online']),'Micrometer exposes run/latency/token/cost/worker meters')
    check(any(m['value']>0 for m in api('/actuator/metrics/agent_tokens')['measurements']),'metrics contain actual token measurements')
    try:response=api('/actuator/metrics',anonymous=True);check(response.get('code') in (401,403),'anonymous metrics access rejected')
    except HTTPError as exc:check(exc.code in (401,403),'anonymous metrics access rejected')
    print(json.dumps({'checks':checks,'runId':run,'recoveredAttempts':recovered['attempts'],'checkpointSeq':outcome['observability']['recovery']['checkpointSeq'],'temporaryProjectCleanedOnExit':True}),flush=True)
finally:
    docker('up','-d','--no-deps','agent')
    if project:api('/airtwin/projects/'+project,{'confirmation':name},method='DELETE')
    if token:api('/logout',{},'POST')
