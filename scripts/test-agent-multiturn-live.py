"""Authenticated, disposable-project checks for durable multi-turn conversations.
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

def wait(run):
    for _ in range(60):
        row=api(root+'/agent/runs/'+run)['data']
        if row['state'] in ('SUCCEEDED','FAILED','CANCELLED','WAITING_INPUT','WAITING_CONFIRMATION'):return row
        time.sleep(1)
    raise AssertionError('Run timed out')

try:
    captcha=api('/captchaImage')
    raw=subprocess.run(['docker','compose','exec','-T','redis','sh','-c','REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli --raw GET "$1"','sh','captcha_codes:'+captcha['uuid']],cwd=ROOT,capture_output=True,text=True,check=True).stdout.strip().strip('"')
    token=api('/login',{'username':settings.get('BOOTSTRAP_ADMIN_USERNAME','airtwin'),'password':settings['BOOTSTRAP_ADMIN_PASSWORD'],'uuid':captcha['uuid'],'code':raw})['token']
    project=api('/airtwin/projects',{'name':name})['data']['id'];root='/airtwin/projects/'+project
    first=api(root+'/agent/runs',{'message':'这是公开的自动测试，请记住本对话测试代号 SKY42，回复已记下即可，不执行平台操作。','requestKey':uuid.uuid4().hex})['data']
    cid=first['conversation_id'];check(wait(first['id'])['state']=='SUCCEEDED','first conceptual chat succeeds without computation')
    body={'message':'刚才的测试代号是什么？再用一句话解释数字孪生。不执行平台操作。','conversationId':cid,'requestKey':uuid.uuid4().hex}
    second=api(root+'/agent/runs',body)['data']
    check(second['id']!=first['id'] and second['turn_number']==2 and second['conversation_id']==cid,'distinct execution shares same conversation')
    check(api(root+'/agent/runs',body)['data']['id']==second['id'],'retry is idempotent')
    completed=wait(second['id']);check(completed['state']=='SUCCEEDED' and 'SKY42' in completed.get('answer',''),'real model recalls preceding visible message')
    rows=api(root+'/agent/runs')['data'];check(len(rows)==1 and rows[0]['id']==second['id'],'sidebar returns one entry with latest turn')
    chat=api(root+'/agent/conversations/'+cid)['data'];check([r['id'] for r in chat['turns']]==[first['id'],second['id']],'history reload returns both messages in order')
    check(rows[0]['conversation_title']==chat['title']==first['request_json']['message'][:160],'original title persists')
    page=api(root+'/agent/conversations/'+cid+'?size=1')['data'];check(page['hasEarlier'] and len(page['turns'])==1,'latest history page is bounded')
    page=api(root+'/agent/conversations/'+cid+'?beforeTurn=2&size=1')['data'];check(not page['hasEarlier'] and page['turns'][0]['id']==first['id'],'earlier page cursor works')
    check(api('/airtwin/projects/00000000-0000-0000-0000-000000000000/agent/conversations/'+cid,allow_error=True).get('code')==404,'wrong project cannot read history')
    independent=api(root+'/agent/runs',{'message':'只回答你好，不执行平台操作。','requestKey':uuid.uuid4().hex})['data'];check(independent['conversation_id']!=cid,'new chat has independent identity')
    wait(independent['id'])
    api(root+'/agent/runs/'+second['id'],method='DELETE');api(root+'/agent/runs/'+second['id'],method='DELETE')
    check(len(api(root+'/agent/runs')['data'])==1,'deletion hides all turns and remains idempotent')
    check(api(root+'/agent/conversations/'+cid,allow_error=True).get('code')==404,'deleted conversation cannot supply memory')
    check(api(root+'/agent/runs/'+first['id'])['data']['id']==first['id'],'audit execution history retained')
    print(json.dumps({'checks':checks,'syntheticProjectOnly':True}),flush=True)
finally:
    if project:api('/airtwin/projects/'+project,{'confirmation':name},method='DELETE')
    if token:api('/logout',{},'POST')

