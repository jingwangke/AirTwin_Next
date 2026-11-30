"""Local disposable integration fixture. Never logs keys, tokens or input contents."""
import json,subprocess,uuid,time
from pathlib import Path
from urllib.request import Request,urlopen
ROOT=Path(__file__).resolve().parents[1]
class Fixture:
    def __init__(self,label):self.token='';self.project=None;self.name=label+'-'+uuid.uuid4().hex[:10]
    def api(self,path,body=None,method=None,allow_error=False):
        req=Request('http://127.0.0.1:18080'+path,None if body is None else json.dumps(body).encode(),{'Content-Type':'application/json',**({'Authorization':'Bearer '+self.token} if self.token else {})},method=method or ('POST' if body is not None else 'GET'))
        with urlopen(req,timeout=60) as r:result=json.load(r)
        if not allow_error and result.get('code',200)!=200:raise RuntimeError(str(result.get('code'))+' '+str(result.get('msg'))[:160])
        return result
    def __enter__(self):
        settings=dict(line.split('=',1) for line in ROOT.joinpath('.env').read_text(encoding='utf-8-sig').splitlines() if '=' in line and not line.startswith('#'))
        c=self.api('/captchaImage');raw=subprocess.run(['docker','compose','exec','-T','redis','sh','-c','REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli --raw GET "$1"','sh','captcha_codes:'+c['uuid']],cwd=ROOT,capture_output=True,text=True,check=True).stdout.strip().strip('"')
        self.token=self.api('/login',{'username':settings.get('BOOTSTRAP_ADMIN_USERNAME','airtwin'),'password':settings['BOOTSTRAP_ADMIN_PASSWORD'],'uuid':c['uuid'],'code':raw})['token']
        try:
            self.project=self.api('/airtwin/projects',{'name':self.name})['data']['id'];self.root='/airtwin/projects/'+self.project
            doc=json.loads(ROOT.joinpath('doc/scene-example.json').read_text(encoding='utf-8-sig'));doc['bounds'].update(widthM=100,lengthM=100,maxAltitudeM=100)
            doc['baseStations']=[{'id':'BS1','name':'Public fixture','xM':50,'yM':50,'heightM':20,'sectors':[{'id':'S1','pattern':'OMNI','azimuthDeg':0,'mechanicalTiltDeg':0,'electricalTiltDeg':0,'txPowerDbm':30,'antennaGainDbi':0,'frequencyMhz':3500,'bandwidthMhz':100,'txPorts':1}]}]
            self.scene=self.api(self.root+'/scenes',doc)['data']['id'];return self
        except BaseException:self.__exit__(None,None,None);raise
    def __exit__(self,*_):
        if self.project:self.api(self.root,{'confirmation':self.name},'DELETE')
        if self.token:self.api('/logout',{},'POST')
    def settle(self,run):
        for _ in range(80):
            row=self.api(self.root+'/agent/runs/'+run)['data']
            if row['state'] not in ('QUEUED','RUNNING'):return row
            time.sleep(1)
        raise TimeoutError('Agent did not settle')
