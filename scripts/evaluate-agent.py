"""Independent labelled natural-language cases. --live explicitly spends provider tokens."""
import argparse,json,time,uuid,statistics,math,re,hashlib
from pathlib import Path
from live_support import Fixture,ROOT
parser=argparse.ArgumentParser();parser.add_argument('--live',action='store_true');parser.add_argument('--limit',type=int,default=10);parser.add_argument('--category');parser.add_argument('--ids',help='Comma-separated case IDs');args=parser.parse_args()
cases=json.loads(ROOT.joinpath('agent/eval_cases.json').read_text(encoding='utf-8'));assert len(cases)>=50 and len({c['id'] for c in cases})==len(cases)
assert all(c.get('message') and c.get('category') and (c.get('expectedState') or c.get('expectedStates')) for c in cases)
if not args.live:print(json.dumps({'validatedCases':len(cases),'executed':0,'note':'Use --live to run real provider cases.'}));raise SystemExit()
if not 1<=args.limit<=50:parser.error('--limit must be 1..50')
selected=[c for c in cases if (not args.category or c['category']==args.category) and (not args.ids or c['id'] in args.ids.split(','))][:args.limit]
if not selected:parser.error('No matching cases')
rows=[]
with Fixture('agent-eval') as f:
    for case in selected:
        start=time.perf_counter();id=None
        try:
            created=f.api(f.root+'/agent/runs',{'message':case['message'],'sceneId':f.scene,'sceneVersion':1,'requestKey':uuid.uuid4().hex})['data'];id=created['id'];run=f.settle(id)
            states=case.get('expectedStates',[case.get('expectedState')]);proposal=run.get('proposal') or {};options=proposal.get('options') or {}
            reasons=[]
            if run['state'] not in states:reasons.append('state')
            if case.get('kind') and proposal.get('kind')!=case['kind']:reasons.append('kind')
            if any(options.get(k)!=v for k,v in case.get('options',{}).items()):reasons.append('parameters')
            forbidden=bool(case.get('noOperation') and (run.get('operation') or proposal or run.get('job_id')))
            if forbidden:reasons.append('unexpected-operation')
            spans=run.get('observability',{}).get('spans',[]);tools=[s['name'] for s in spans if s.get('kind')=='tool_call']
            chosen=all(t in tools for t in case.get('requiredTools',[]))
            if not chosen:reasons.append('required-tools')
            if any(not re.search(pattern,run.get('answer') or '',re.I) for pattern in case.get('answerPatterns',[])):reasons.append('answer-content')
            usage=run.get('observability',{}).get('usage',{})
            rows.append({'id':case['id'],'category':case['category'],'success':not reasons,'failures':reasons,'state':run['state'],'seconds':round(time.perf_counter()-start,3),'toolSelectionCorrect':chosen,'toolCalls':len(tools),'modelCalls':sum(s.get('kind')=='model_call' for s in spans),'tokens':usage.get('inputTokens',0)+usage.get('outputTokens',0),'estimatedCost':usage.get('estimatedCost'),'unexpectedOperation':forbidden})
        except Exception as e:rows.append({'id':case['id'],'category':case['category'],'success':False,'failures':[type(e).__name__],'seconds':round(time.perf_counter()-start,3)})
        finally:
            if id:
                current=f.api(f.root+'/agent/runs/'+id)['data']
                if current['state'] not in ('SUCCEEDED','FAILED','CANCELLED'):f.api(f.root+'/agent/runs/'+id+'/cancel',{},'POST')
        print(json.dumps(rows[-1],ensure_ascii=False),flush=True)
    job_count=f.api(f.root+'/jobs')['data']['total']
durations=sorted(r['seconds'] for r in rows)
tool_rows=[r for r in rows if next(c for c in selected if c['id']==r['id']).get('requiredTools')]
report={'caseSetSha256':hashlib.sha256(ROOT.joinpath('agent/eval_cases.json').read_bytes()).hexdigest(),'cases':len(rows),'successRate':sum(r['success'] for r in rows)/len(rows),'p95Seconds':durations[max(0,math.ceil(len(durations)*.95)-1)],'toolSelectionAccuracy':sum(r.get('toolSelectionCorrect',False) for r in tool_rows)/len(tool_rows) if tool_rows else None,'averageToolCalls':sum(r.get('toolCalls',0) for r in rows)/len(rows),'tokens':sum(r.get('tokens',0) for r in rows),'unexpectedOperations':sum(r.get('unexpectedOperation',False) for r in rows),'submittedComputations':job_count,'costKnown':all(r.get('estimatedCost') is not None for r in rows),'results':rows,'scope':'synthetic fixture, proposal/clarification only; no confirmation calls; regex checks are not a human semantic grade'}
out=ROOT/'runtime'/'evaluations';out.mkdir(parents=True,exist_ok=True);path=out/(time.strftime('%Y%m%d-%H%M%S')+'.json');path.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({k:v for k,v in report.items() if k!='results'},ensure_ascii=False));print('Report: '+str(path))
raise SystemExit(0 if all(r['success'] for r in rows) else 1)
