"""Authenticated, disposable-project checks for persistent chat deletion.
No existing user conversation, computation or file is modified.
"""
import json
import subprocess
import time
import uuid
from pathlib import Path
from urllib.request import Request,urlopen

ROOT=Path(__file__).resolve().parents[1]
settings=dict(line.split('=',1) for line in ROOT.joinpath('.env').read_text(encoding='utf-8-sig').splitlines() if '=' in line and not line.startswith('#'))
token='';project=None;name='chat-delete-'+uuid.uuid4().hex[:8];checks=0
def api(path,body=None,method=None,allow_error=False):
    request=Request('http://127.0.0.1:18080'+path,None if body is None else json.dumps(body).encode(),{'Content-Type':'application/json',**({'Authorization':'Bearer '+token} if token else {})},method=method or ('POST' if body is not None else 'GET'))
    with urlopen(request,timeout=30) as response:result=json.load(response)
    if not allow_error and result.get('code',200)!=200:raise RuntimeError(str(result.get('code'))+' '+str(result.get('msg'))[:250])
    return result
def check(condition,label):
    global checks
    assert condition,label
    checks+=1;print('PASS '+label,flush=True)
try:
    captcha=api('/captchaImage')
    raw=subprocess.run(['docker','compose','exec','-T','redis','sh','-c','REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli --raw GET "$1"','sh','captcha_codes:'+captcha['uuid']],cwd=ROOT,capture_output=True,text=True,check=True).stdout.strip().strip('"')
    token=api('/login',{'username':settings.get('BOOTSTRAP_ADMIN_USERNAME','airtwin'),'password':settings['BOOTSTRAP_ADMIN_PASSWORD'],'uuid':captcha['uuid'],'code':raw})['token']
    project=api('/airtwin/projects',{'name':name})['data']['id'];root='/airtwin/projects/'+project
    pending=api(root+'/agent/runs',{'message':'查询项目概况','requestKey':uuid.uuid4().hex})['data']['id']
    check(api('/airtwin/projects/00000000-0000-0000-0000-000000000000/agent/runs/'+pending,method='DELETE',allow_error=True).get('code')==404,'wrong project cannot delete conversation')
    api(root+'/agent/runs/'+pending,method='DELETE')
    api(root+'/agent/runs/'+pending,method='DELETE')
    check(not any(r['id']==pending for r in api(root+'/agent/runs')['data']),'conversation stays hidden on refetch; repeat deletion is idempotent')
    stopped=api(root+'/agent/runs/'+pending)['data']
    check(stopped['state'] in ('CANCELLED','SUCCEEDED'),'unsubmitted work stops or was already complete')
    check(sum(s['name']=='CONVERSATION_DELETED' for s in stopped['steps'])==1,'deletion is audited exactly once')
    scene=api(root+'/scenes',json.loads(ROOT.joinpath('doc/scene-example.json').read_text(encoding='utf-8-sig')))['data']['id']
    run=api(root+'/agent/runs',{'message':'只校验当前场景，生成 VALIDATE_SCENE 方案，options 为 {}。','sceneId':scene,'sceneVersion':1,'requestKey':uuid.uuid4().hex})['data']['id']
    for _ in range(65):
        proposal=api(root+'/agent/runs/'+run)['data']
        if proposal['state'] not in ('QUEUED','RUNNING'):break
        time.sleep(2)
    check(proposal['state']=='WAITING_CONFIRMATION','real model generated scene validation proposal')
    linked=api(root+'/agent/runs/'+run+'/confirm',{'proposalHash':proposal['proposal_hash']})['data'];job=linked['job_id']
    api(root+'/agent/runs/'+run,method='DELETE')
    check(not any(r['id']==run for r in api(root+'/agent/runs')['data']),'submitted conversation disappears from list')
    for _ in range(60):
        computation=api(root+'/jobs/'+job)['data']
        if computation['state'] in ('SUCCEEDED','FAILED','CANCELLED'):break
        time.sleep(1)
    check(computation['state']=='SUCCEEDED','deleting chat preserves and completes submitted computation')
    check(computation['submission_source']=='AGENT','AI provenance retained')
    check(api(root+'/agent/runs/'+run)['data']['job_id']==job,'audit linkage retained')
    print(json.dumps({'checks':checks,'temporaryProject':True}),flush=True)
finally:
    if project:api('/airtwin/projects/'+project,{'confirmation':name},method='DELETE')
    if token:api('/logout',{},'POST')
