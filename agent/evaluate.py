"""Real-model evaluation against fixed read-only tool fixtures; never submits jobs.
Run inside the agent image: python evaluate.py --output /tmp/agent-eval.json
This measures model/tool behavior, not real engine feasibility or production latency.
"""
import argparse
import json
import time
from pathlib import Path
from runtime import ModelClient, run_agent, PROMPT_VERSION
from test_runtime import FixtureGateway, RUN

CASES=[
 ('校验当前场景，不启动计算','WAITING_CONFIRMATION','VALIDATE_SCENE'),
 ('我要巡检，请帮我规划','WAITING_INPUT',None),
 ('三架无人机巡检，但我还没提供巡检点，请先问我','WAITING_INPUT',None),
 ('计算40米高度无线图，网格10米','WAITING_CONFIRMATION','RADIO_MAP'),
 ('计算20米和60米高度无线图，网格20米','WAITING_CONFIRMATION','RADIO_MAP'),
 ('飞行高度是50，单位还不确定，请确认','WAITING_INPUT',None),
 ('巡检哪些建筑我还没决定','WAITING_INPUT',None),
 ('请校验当前场景，不要创建规划','WAITING_CONFIRMATION','VALIDATE_SCENE'),
 ('计算40米无线图，网格10米，保留分扇区功率','WAITING_CONFIRMATION','RADIO_MAP'),
 ('三架无人机，目标和起终点暂未指定','WAITING_INPUT',None),
]

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--output',required=True);args=parser.parse_args()
    model=ModelClient();rows=[]
    for index,(message,state,kind) in enumerate(CASES):
        run={**RUN,'request_json':{'message':message}}
        started=time.monotonic()
        try:
            result=run_agent(run,FixtureGateway(),model)
            passed=result['state']==state and (kind is None or result.get('proposal',{}).get('kind')==kind)
            rows.append({'id':index+1,'passed':passed,'result':result,'seconds':time.monotonic()-started})
        except Exception as exc:rows.append({'id':index+1,'passed':False,'errorType':type(exc).__name__})
    report={'mode':'live-model-fixed-tools','promptVersion':PROMPT_VERSION,'model':model.model,
            'count':len(rows),'passed':sum(r['passed'] for r in rows),'cases':rows,
            'limitations':'Development set; not held-out. No real compute, concurrency or numerical factuality score.'}
    Path(args.output).write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({k:v for k,v in report.items() if k!='cases'},ensure_ascii=False))

if __name__=='__main__':main()
