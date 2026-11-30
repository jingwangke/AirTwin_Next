"""Local-only live smoke: real provider, temporary project, no secret output."""
import json
import subprocess
import time
import uuid
import argparse
from pathlib import Path
from urllib.request import Request, urlopen

ROOT=Path(__file__).resolve().parents[1]

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--fleet',action='store_true');parser.add_argument('--radio',action='store_true');parser.add_argument('--approval-ui',action='store_true');args=parser.parse_args()
    if args.fleet and args.radio:parser.error('Choose fleet or radio')
    settings=dict(line.split('=',1) for line in ROOT.joinpath('.env').read_text(encoding='utf-8-sig').splitlines() if '=' in line and not line.startswith('#'))
    token='';project=scene=job=None;project_name='agent-smoke-'+uuid.uuid4().hex[:8]
    def api(path,body=None,method=None):
        headers={'Content-Type':'application/json'}
        if token:headers['Authorization']='Bearer '+token
        request=Request('http://127.0.0.1:18080'+path,None if body is None else json.dumps(body).encode(),headers,method=method or ('POST' if body is not None else 'GET'))
        with urlopen(request,timeout=20) as response:result=json.load(response)
        if result.get('code',200)!=200:raise RuntimeError('API business error '+str(result.get('code'))+' '+str(result.get('msg'))[:250])
        return result
    try:
        for attempt in range(60):
            try:
                api('/health/live');break
            except Exception:
                if attempt==59:raise
                time.sleep(1)
        captcha=api('/captchaImage')
        raw=subprocess.run(['docker','compose','exec','-T','redis','sh','-c','REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli --raw GET "$1"','sh','captcha_codes:'+captcha['uuid']],cwd=ROOT,capture_output=True,text=True,check=True).stdout.strip().strip('"')
        login=api('/login',{'username':settings.get('BOOTSTRAP_ADMIN_USERNAME','airtwin'),'password':settings['BOOTSTRAP_ADMIN_PASSWORD'],'uuid':captcha['uuid'],'code':raw})
        token=login['token']
        project=api('/airtwin/projects',{'name':project_name})['data']['id']
        root='/airtwin/projects/'+project
        document=json.loads(ROOT.joinpath('doc/scene-example.json').read_text(encoding='utf-8-sig'))
        if args.radio:document['name']='天河-石牌扩展区'
        if args.fleet or args.radio:
            document['bounds'].update(widthM=100,lengthM=100,maxAltitudeM=100)
            document['baseStations']=[{'id':'BS1','name':'Agent fleet fixture','xM':50,'yM':50,'heightM':20,'sectors':[
                {'id':'S1','pattern':'OMNI','azimuthDeg':0,'mechanicalTiltDeg':0,'electricalTiltDeg':0,'txPowerDbm':30,
                 'antennaGainDbi':0,'frequencyMhz':3500,'bandwidthMhz':100,'txPorts':1}]}]
        scene=api(root+'/scenes',document)['data']['id']
        body={'message':'请校验当前场景，生成 VALIDATE_SCENE 方案，options 使用空对象。不要启动无线计算或航线规划。','sceneId':scene,'sceneVersion':1,'requestKey':uuid.uuid4().hex}
        if args.fleet:body['message']='规划两架无人机的完整巡检航线。坐标为局部米：UAV1从[10,20,40]到[80,20,40]，中途访问[40,20,40]；UAV2从[10,80,40]到[80,80,40]，中途访问[40,80,40]。飞行高度层40米，网格10米，速度10米每秒，最低SINR为-12dB，最大时长120秒。自动准备无线覆盖并规划，不要只做区域校验。'
        if args.radio:
            # Exact user-provided instruction, with public fixture geometry only; no historical run replay.
            body['message']='生成天河-石牌扩展区的60m高的热力图'
        run=api(root+'/agent/runs',body)['data'];runid=run['id']
        assert api(root+'/agent/runs',body)['data']['id']==runid,'Request replay created a duplicate run'
        for _ in range(75):
            run=api(root+'/agent/runs/'+runid)['data']
            if run['state'] not in ('QUEUED','RUNNING'):break
            time.sleep(2)
        if args.fleet and run['state']=='WAITING_INPUT':
            api(root+'/agent/runs/'+runid+'/reply',{'message':'确认：上述两个中途点就是全部巡检目标，其余点仅为各机起终点；使用 continuous 仿真占用模式，不要求真实基地。全部任务与约束均已明确，请直接生成 FLEET_PLAN 方案。'+body['message']})
            for _ in range(75):
                run=api(root+'/agent/runs/'+runid)['data']
                if run['state'] not in ('QUEUED','RUNNING'):break
                time.sleep(2)
        if run['state']!='WAITING_CONFIRMATION':
            for step in run.get('steps',[]):
                telemetry=step.get('payload',{}).get('telemetry')
                if telemetry:print(json.dumps({'telemetry':telemetry},ensure_ascii=False),flush=True)
            raise RuntimeError('Agent state='+run['state']+' error='+str(run.get('error_message'))+' answer='+str(run.get('answer')))
        assert run['proposal']['kind']==('FLEET_PLAN' if args.fleet else 'RADIO_MAP' if args.radio else 'VALIDATE_SCENE')
        if args.radio:assert run['proposal']['options']['heightsM']==[60]
        elif not args.fleet:assert run['proposal']['options']=={}
        else:
            assert len(run['proposal']['options']['tasks'])==2
            assert run['proposal']['options'].get('minSinrDb')==-12, json.dumps(run['proposal'],ensure_ascii=False)
            assert 'radioJobId' not in run['proposal']['options']
        if args.approval_ui:
            print(json.dumps({'approvalUiProject':project,'name':project_name,'run':runid}),flush=True)
            for _ in range(120):
                current=api(root+'/agent/runs/'+runid)['data']
                if current['state']!='WAITING_CONFIRMATION':break
                time.sleep(1)
            if current['state']=='WAITING_CONFIRMATION':raise RuntimeError('Browser confirmation was not submitted before test deadline')
        confirmed=api(root+'/agent/runs/'+runid+'/confirm',{'proposalHash':run['proposal_hash']})['data']
        job=confirmed['job_id']
        assert api(root+'/jobs/'+job)['data']['submission_source']=='AGENT','Agent source was not persisted'
        listed=api(root+'/jobs')['data']['rows']
        assert next(row for row in listed if row['id']==job)['submission_source']=='AGENT','List omitted Agent source'
        assert api(root+'/agent/runs/'+runid+'/confirm',{'proposalHash':run['proposal_hash']})['data']['job_id']==job,'Confirmation replay created duplicate compute'
        for _ in range(150):
            run=api(root+'/agent/runs/'+runid)['data']
            if run['state'] in ('SUCCEEDED','FAILED','CANCELLED'):break
            time.sleep(2)
        if run['state']!='SUCCEEDED':raise RuntimeError('Compute state='+run['state']+' error='+str(run.get('error_message')))
        if args.fleet:
            result=api(root+'/jobs/'+job+'/result')['data']['result']
            assert len(result['paths'])==2
            assert result['continuousSeparationAuditPassed'] is True
            assert result['geometryAndRadioAuditPassed'] is True
        if args.radio:
            result=api(root+'/jobs/'+job+'/result')['data']['result']
            assert len(result['layers'])==1 and result['layers'][0]['heightM']==60
        api(root+'/jobs/'+job,method='DELETE');job=None
        retained=api(root+'/agent/runs/'+runid)['data']
        assert retained['state']=='SUCCEEDED' and retained['executionUnavailable'] is True,'Deleted computation broke retained Agent history'
        print(json.dumps({'liveProvider':True,'proposalConfirmed':True,'computeState':run['state'],'requestIdempotent':True,'confirmationIdempotent':True,'historyReadableAfterComputeDeletion':True,'stepCount':len(run.get('steps',[]))}))
    finally:
        if project:
            root='/airtwin/projects/'+project
            if job:
                state=api(root+'/jobs/'+job)['data']['state']
                if state not in ('SUCCEEDED','FAILED','CANCELLED'):api(root+'/jobs/'+job+'/cancel',{},'POST')
                else:api(root+'/jobs/'+job,method='DELETE')
            # Remove only this uniquely named test project, including hidden radio dependencies.
            api(root,{'confirmation':project_name},method='DELETE')
        if token:api('/logout',{},'POST')

if __name__=='__main__':main()
