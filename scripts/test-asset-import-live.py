"""Authenticated, disposable-project checks for asynchronous map imports.
No existing user conversation, computation or file is modified.
"""
import json
import subprocess
import time
import uuid
import io,zipfile,struct,argparse
parser=argparse.ArgumentParser();parser.add_argument('--cleanup',action='store_true');args=parser.parse_args()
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

def archive():
    output=io.BytesIO();mesh=b'ATPNRM1\0'+struct.pack('<IIfff',1,375000,0,0,0)+bytes(375000*4)
    manifest={'format':'airtwin-city-map-v1','version':2,'mapName':'Synthetic import fixture','origin_wgs84':[113.35,23.15],'meters_per_longitude_degree':102000,'meters_per_latitude_degree':111320,'tiles':[{'id':f'0_{i}','bounds_m':[0,0,100,100]} for i in range(4)],'regions':[]}
    with zipfile.ZipFile(output,'w',compression=zipfile.ZIP_STORED) as z:
        z.writestr('manifest.json',json.dumps(manifest))
        for i in range(4):z.writestr(f'tiles/0_{i}.bin',mesh)
    return output.getvalue(),mesh

def upload(content,key):
    boundary='at-'+uuid.uuid4().hex
    data=(f'--{boundary}\r\nContent-Disposition: form-data; name="requestKey"\r\n\r\n{key}\r\n--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="fixture.zip"\r\nContent-Type: application/zip\r\n\r\n').encode()+content+f'\r\n--{boundary}--\r\n'.encode()
    req=Request('http://127.0.0.1:18080'+root+'/asset-imports',data,{'Authorization':'Bearer '+token,'Content-Type':'multipart/form-data; boundary='+boundary})
    with urlopen(req,timeout=60) as r:return json.load(r)

def wait_import(id):
    for _ in range(80):
        row=api(root+'/asset-imports/'+id)['data']
        if row['state'] in ('SUCCEEDED','FAILED','CANCELLED'):return row
        time.sleep(.5)
    raise AssertionError('Import timed out')

try:
    captcha=api('/captchaImage');raw=subprocess.run(['docker','compose','exec','-T','redis','sh','-c','REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli --raw GET "$1"','sh','captcha_codes:'+captcha['uuid']],cwd=ROOT,capture_output=True,text=True,check=True).stdout.strip().strip('"')
    token=api('/login',{'username':settings.get('BOOTSTRAP_ADMIN_USERNAME','airtwin'),'password':settings['BOOTSTRAP_ADMIN_PASSWORD'],'uuid':captcha['uuid'],'code':raw})['token']
    project=api('/airtwin/projects',{'name':name})['data']['id'];root='/airtwin/projects/'+project
    content,mesh=archive();key=uuid.uuid4().hex;check(len(content)>5000000,'fixture crosses legacy synchronous size threshold')
    started=upload(content,key);check(started['code']==200 and started['data']['state'] in ('QUEUED','RUNNING','SUCCEEDED'),'upload returns a durable import job')
    id=started['data']['id'];check('lease_token' not in started['data'] and 'storage_path' not in started['data'],'public response hides worker lease and storage path')
    done=wait_import(id);check(done['state']=='SUCCEEDED' and done['progress']==100,'background parser publishes complete asset')
    asset=done['asset_id'];manifest=api(root+'/assets/'+asset+'/map/manifest')['data'];check(len(manifest['tiles'])==4,'published manifest references all validated tiles')
    request=Request('http://127.0.0.1:18080'+root+'/assets/'+asset+'/map/tiles/0_0',headers={'Authorization':'Bearer '+token})
    with urlopen(request,timeout=20) as r:check(r.read()==mesh,'tile API reads exact persisted file-backed bytes')
    usage=api(root+'/assets/usage')['data'];check(usage['fileCount']==1 and usage['byteSize']==len(content),'quota converts reservation to asset exactly once')
    check(upload(content,key)['data']['id']==id,'completed import replay is idempotent')
    check(upload(content[:-1]+b'x',key)['code']==409,'same key with different content is rejected')
    failed=upload(b'not-a-map',uuid.uuid4().hex)['data'];check(wait_import(failed['id'])['state']=='FAILED','invalid archive fails without publishing partial resources')
    check(api(root+'/assets/usage')['data']['fileCount']==1,'failed import releases its quota reservation')
    if args.cleanup:
        removed=False
        for _ in range(45):
            state=subprocess.run(['docker','compose','exec','-T','api','sh','-c','if test -e "$1"; then echo exists; else echo removed; fi','sh','/app/runtime/uploads/imports/'+failed['id']],cwd=ROOT,capture_output=True,text=True)
            if state.returncode==0 and state.stdout.strip()=='removed':removed=True;break
            time.sleep(2)
        check(removed,'maintenance physically removes failed staging directory')
    pending=upload(content,uuid.uuid4().hex)['data'];cancel=api(root+'/asset-imports/'+pending['id']+'/cancel',{},'POST')['data'];ended=wait_import(pending['id'])
    check(ended['state']=='CANCELLED' if cancel['state']!='SUCCEEDED' else ended['state']=='SUCCEEDED','cancel/finish race has a consistent terminal result')
    if ended['state']=='SUCCEEDED':api(root+'/assets/'+ended['asset_id'],method='DELETE')
    check(api(root+'/assets/usage')['data']['fileCount']==1,'cancelled import releases reserved file count')
    check(api('/airtwin/projects/00000000-0000-0000-0000-000000000000/asset-imports/'+id,allow_error=True).get('code')==404,'import status is project isolated')
    check(len(api(root+'/asset-imports')['data'])==3,'import history remains readable across independent requests')
    print(json.dumps({'checks':checks,'syntheticMapOnly':True}),flush=True)
finally:
    if project:api('/airtwin/projects/'+project,{'confirmation':name},method='DELETE')
    if token:api('/logout',{},'POST')

