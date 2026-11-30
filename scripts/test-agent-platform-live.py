"""Real-provider platform operation checks in a uniquely named disposable project.
Uses existing captcha auth; never prints credentials. No existing business project is mutated.
"""
import json
import subprocess
import time
import uuid
from pathlib import Path
from urllib.request import Request, urlopen
ROOT=Path(__file__).resolve().parents[1]

def main():
    settings=dict(line.split('=',1) for line in ROOT.joinpath('.env').read_text(encoding='utf-8-sig').splitlines() if '=' in line and not line.startswith('#'))
    token='';project=None;name='agent-platform-'+uuid.uuid4().hex[:8];checks=[]
    def api(path,body=None,method=None,allow_error=False):
        headers={'Content-Type':'application/json'}
        if token:headers['Authorization']='Bearer '+token
        request=Request('http://127.0.0.1:18080'+path,None if body is None else json.dumps(body).encode(),headers,method=method or ('POST' if body is not None else 'GET'))
        with urlopen(request,timeout=30) as response:result=json.load(response)
        if not allow_error and result.get('code',200)!=200:raise RuntimeError('API '+str(result.get('code'))+' '+str(result.get('msg'))[:300])
        return result
    def check(condition,label):
        if not condition:raise AssertionError(label)
        checks.append(label);print('PASS '+label,flush=True)
    def upload(kind,filename,content):
        boundary='----airtwin-'+uuid.uuid4().hex
        multipart=(f'--{boundary}\r\nContent-Disposition: form-data; name="kind"\r\n\r\n{kind}\r\n--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{filename}"\r\nContent-Type: application/octet-stream\r\n\r\n').encode()+content+f'\r\n--{boundary}--\r\n'.encode()
        request=Request('http://127.0.0.1:18080'+root+'/assets',multipart,{'Authorization':'Bearer '+token,'Content-Type':'multipart/form-data; boundary='+boundary},method='POST')
        with urlopen(request,timeout=20) as response:return json.load(response)['data']['id']
    def settle(run):
        for _ in range(65):
            data=api(root+'/agent/runs/'+run)['data']
            if data['state'] not in ('QUEUED','RUNNING'):return data
            time.sleep(2)
        raise RuntimeError('Agent did not settle')
    def operate(action,args,scene=None,version=None):
        # Explicit structured task isolates tool/service behavior from open-ended planning.
        task={'message':'请使用 propose_platform_operation 生成以下平台操作方案，不要执行巡检。操作：'+action+'，argumentsJson 为：'+json.dumps(args,ensure_ascii=False),
              'requestKey':uuid.uuid4().hex}
        if scene:task.update(sceneId=scene,sceneVersion=version)
        run=api(root+'/agent/runs',task)['data']['id'];proposal=settle(run)
        if proposal['state']!='WAITING_CONFIRMATION':
            print(json.dumps({'action':action,'state':proposal['state'],'error':proposal.get('error_message'),'answer':proposal.get('answer'),'telemetry':[s.get('payload',{}).get('telemetry') for s in proposal.get('steps',[]) if s.get('payload',{}).get('telemetry')]},ensure_ascii=False),flush=True)
        check(proposal['state']=='WAITING_CONFIRMATION' and proposal.get('operation',{}).get('action')==action,'proposal '+action)
        body={'proposalHash':proposal['proposal_hash'],'acknowledgeDeletion':True}
        if action.startswith('delete_'):
            rejected=api(root+'/agent/runs/'+run+'/confirm',{'proposalHash':proposal['proposal_hash']},allow_error=True)
            check(rejected.get('code')==400,'delete needs explicit acknowledgement')
        result=api(root+'/agent/runs/'+run+'/confirm',body)['data']
        if action!='delete_project':
            repeated=api(root+'/agent/runs/'+run+'/confirm',body)['data']
            check(repeated.get('operation_result')==result.get('operation_result'),'idempotent '+action)
        return result
    try:
        for attempt in range(60):
            try:api('/health/live');break
            except Exception:
                if attempt==59:raise
                time.sleep(1)
        captcha=api('/captchaImage')
        raw=subprocess.run(['docker','compose','exec','-T','redis','sh','-c','REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli --raw GET "$1"','sh','captcha_codes:'+captcha['uuid']],cwd=ROOT,capture_output=True,text=True,check=True).stdout.strip().strip('"')
        token=api('/login',{'username':settings.get('BOOTSTRAP_ADMIN_USERNAME','airtwin'),'password':settings['BOOTSTRAP_ADMIN_PASSWORD'],'uuid':captcha['uuid'],'code':raw})['token']
        project=api('/airtwin/projects',{'name':name})['data']['id'];root='/airtwin/projects/'+project
        renamed=name+'-updated'
        operate('update_project',{'name':renamed,'description':'Agent platform test'})
        name=renamed
        check(api(root)['data']['name']==name,'project name persisted without scene')
        document=json.loads(ROOT.joinpath('doc/scene-example.json').read_text(encoding='utf-8-sig'))
        scene=operate('create_scene',{'document':document})['operation_result']['scene']['id']
        check(api(root+'/scenes/'+scene)['data']['current_version']==1,'scene created')
        station=document['baseStations'][0];sector=station['sectors'][0]
        outcome=operate('update_station',{'sceneId':scene,'expectedVersion':1,'stationId':station['id'],'sectorId':sector['id'],'patch':{'txPowerDbm':32}},scene,1)
        saved=api(root+'/scenes/'+scene)['data']
        check(saved['current_version']==2,'station change creates revision')
        changed=saved['document']['baseStations'][0]['sectors'][0]
        check(changed['txPowerDbm']==32 and changed['electricalTiltDeg']==sector['electricalTiltDeg'] and changed['mechanicalTiltDeg']==sector['mechanicalTiltDeg'],'power changes without mixing tilt')
        operate('update_scene',{'sceneId':scene,'expectedVersion':2,'patch':{'description':'Updated through platform Agent'}},scene,2)
        check(api(root+'/scenes/'+scene)['data']['current_version']==3,'scene metadata update creates revision')
        template=Request('http://127.0.0.1:18080/airtwin/templates/base-stations.xlsx',headers={'Authorization':'Bearer '+token})
        with urlopen(template,timeout=20) as response:excel=upload('BASE_STATIONS_XLSX','agent-stations.xlsx',response.read())
        operate('import_base_stations',{'sceneId':scene,'expectedVersion':3,'assetId':excel},scene,3)
        imported=api(root+'/scenes/'+scene)['data']
        check(imported['current_version']==4 and imported['document']['baseStations'][0]['sectors'][0]['txPowerDbm']==43,'actual XLSX import persists revision')
        computation=api(root+'/jobs',{'sceneId':scene,'sceneVersion':4,'kind':'VALIDATE_SCENE','options':{}})['data']['id']
        for _ in range(90):
            status=api(root+'/jobs/'+computation)['data']['state']
            if status in ('SUCCEEDED','FAILED','CANCELLED'):break
            time.sleep(1)
        check(status=='SUCCEEDED','real compute available for export')
        exported=operate('export_job',{'jobId':computation,'format':'json'})
        check(exported['operation_result']['download']['jobId']==computation,'export receipt targets actual job')
        download=Request('http://127.0.0.1:18080'+root+'/jobs/'+computation+'/export?format=json',headers={'Authorization':'Bearer '+token})
        with urlopen(download,timeout=30) as response:
            check('attachment' in response.headers.get('Content-Disposition','') and len(response.read())>0,'actual authenticated result download')
        operate('download_template',{})
        # Upload a real project asset through the same multipart endpoint as the browser.
        content=b'{"type":"FeatureCollection","features":[]}'
        asset=upload('BUILDINGS_GEOJSON','agent-empty.geojson',content)
        task=api(root+'/agent/runs',{'message':'列出当前项目文件，使用 platform_query 的 list_assets，然后引用证据说明文件名。不要生成计算方案。','requestKey':uuid.uuid4().hex,'assetIds':[asset]})['data']['id']
        report=settle(task);check(report['state']=='SUCCEEDED' and 'agent-empty.geojson' in report.get('answer',''),'real model lists project attachments')
        operate('download_asset',{'assetId':asset})
        download=Request('http://127.0.0.1:18080'+root+'/assets/'+asset+'/content',headers={'Authorization':'Bearer '+token})
        with urlopen(download,timeout=20) as response:check(response.read()==content,'actual asset download matches uploaded bytes')
        operate('delete_asset',{'assetId':asset})
        operate('delete_job',{'jobId':computation})
        operate('delete_scene',{'sceneId':scene,'expectedVersion':4},scene,4)
        check(api(root+'/scenes')['data']['total']==0,'scene deleted and operation audit retained')
        operate('delete_project',{'confirmation':name});project=None
        print(json.dumps({'checks':len(checks),'realProvider':True,'temporaryResourcesCleaned':True}),flush=True)
    finally:
        if project:
            try:api('/airtwin/projects/'+project,{'confirmation':name},method='DELETE')
            except Exception as exc:print('Cleanup requires inspection: '+type(exc).__name__,flush=True)
        if token:api('/logout',{},'POST')

if __name__=='__main__':main()
