"""Bounded local HTTP capacity probe with disposable data; no model calls."""
import argparse,concurrent.futures,json,time,uuid,math,threading,subprocess
from collections import Counter
from live_support import Fixture,ROOT
parser=argparse.ArgumentParser();parser.add_argument('--run',action='store_true');parser.add_argument('--requests',type=int,default=40);parser.add_argument('--concurrency',type=int,default=8);args=parser.parse_args()
if not args.run:print('Use --run in a development deployment; creates and removes one synthetic project.');raise SystemExit()
if not 1<=args.requests<=200 or not 1<=args.concurrency<=16:parser.error('requests 1..200; concurrency 1..16')
rows=[];snapshots=[];stopped=threading.Event()
def sample():
    ids=subprocess.run(['docker','compose','ps','-q','api','worker','mysql'],cwd=ROOT,capture_output=True,text=True,check=True).stdout.split()
    while not stopped.is_set():
        r=subprocess.run(['docker','stats','--no-stream','--format','{{json .}}',*ids],cwd=ROOT,capture_output=True,text=True)
        for line in r.stdout.splitlines():
            try:
                data=json.loads(line);snapshots.append({k:data.get(k) for k in ['Name','CPUPerc','MemUsage','PIDs']})
            except ValueError:pass
        stopped.wait(2)
def lock_snapshot():
    command = 'MYSQL_PWD="$MYSQL_PASSWORD" mysql -u"$MYSQL_USER" "$MYSQL_DATABASE" -N'
    result=subprocess.run(['docker','compose','exec','-T','mysql','sh','-c',command],input="SHOW GLOBAL STATUS LIKE 'Innodb_row_lock_%';",cwd=ROOT,capture_output=True,text=True)
    return {parts[0]:int(parts[1]) for line in result.stdout.splitlines() if len(parts:=line.split())==2 and parts[1].isdigit()}
with Fixture('backend-load') as f:
    monitor=threading.Thread(target=sample,daemon=True);monitor.start()
    try:
        locks_before=lock_snapshot()
        start=time.perf_counter()
        def request(i):
            began=time.perf_counter()
            try:
                if i%4==0:result=f.api(f.root+'/jobs',allow_error=True)
                else:result=f.api(f.root+'/jobs',{'sceneId':f.scene,'sceneVersion':1,'kind':'VALIDATE_SCENE','options':{},'requestKey':uuid.uuid4().hex},allow_error=True)
                return {'code':result.get('code',200),'milliseconds':round((time.perf_counter()-began)*1000,3)}
            except Exception as e:return {'code':type(e).__name__,'milliseconds':round((time.perf_counter()-began)*1000,3)}
        with concurrent.futures.ThreadPoolExecutor(max_workers=args.concurrency) as pool:rows=list(pool.map(request,range(args.requests)))
        elapsed=time.perf_counter()-start
        # Export pool metrics when available; unavailable measurements remain explicitly unknown.
        pool_metrics={}
        for metric in ['airtwin_db_connections?tag=state:active','airtwin_db_connections_max']:
            try:pool_metrics[metric]=f.api('/actuator/metrics/'+metric).get('measurements')
            except Exception:pool_metrics[metric]=None
        for _ in range(90):
            jobs=f.api(f.root+'/jobs?size=100')['data']['rows']
            active=[j for j in jobs if j['state'] not in ('SUCCEEDED','FAILED','CANCELLED')]
            if not active:break
            time.sleep(1)
        if active:
            for j in active:f.api(f.root+'/jobs/'+j['id']+'/cancel',{},'POST')
            for _ in range(40):
                jobs=f.api(f.root+'/jobs?size=100')['data']['rows']
                if all(j['state'] in ('SUCCEEDED','FAILED','CANCELLED') for j in jobs):break
                time.sleep(1)
        completed=[j for j in jobs if j['state']=='SUCCEEDED']
        distribution=sorted(row['milliseconds'] for row in rows)
        locks_after=lock_snapshot()
        lock_delta={key:locks_after[key]-value for key,value in locks_before.items() if key in locks_after and key in ('Innodb_row_lock_waits','Innodb_row_lock_time')}
        report={'rowLockDelta':lock_delta,'requests':args.requests,'concurrency':args.concurrency,'codes':dict(Counter(str(r['code']) for r in rows)),'p50Ms':distribution[len(distribution)//2],'p95Ms':distribution[max(0,math.ceil(len(distribution)*.95)-1)],'maxMs':max(distribution),'httpRequestsPerSecond':round(len(rows)/elapsed,2),'computedTasks':len(completed),'taskStates':dict(Counter(j['state'] for j in jobs)),'containerSamples':snapshots,'connectionPool':pool_metrics,'scope':'local HTTP mix: 25% list, 75% small validation submissions; not radio/planner production throughput'}
    finally:stopped.set();monitor.join(8)
out=ROOT/'runtime'/'capacity';out.mkdir(parents=True,exist_ok=True);path=out/(time.strftime('%Y%m%d-%H%M%S')+'.json');path.write_text(json.dumps(report,indent=2),encoding='utf-8');print(json.dumps(report));print('Report: '+str(path))
