interface TimedRun {
  state:string;observationReceivedAt?:number;
  observability?:{spans:{status:string;duration_ms:number;kind?:string}[]};
  steps?:{payload:Record<string,unknown>}[];
  execution?:{state?:string;created_at?:string;updated_at?:string};
}
export function agentElapsed(run:TimedRun,now:number):number|undefined {
  const iso=(value?:string)=>value&&/T.*(?:Z|[+-]\d\d:\d\d)$/.test(value)?Date.parse(value):NaN;
  const start=iso(run.execution?.created_at),end=iso(run.execution?.updated_at);
  const compute=typeof start==='number'&&typeof end==='number'&&Number.isFinite(start)&&Number.isFinite(end)?Math.max(0,end-start):0;
  if(run.observability?.spans.length){
    const spans=run.observability.spans;
    if(['WAITING_JOB','CANCEL_REQUESTED'].includes(run.state)&&['SUCCEEDED','FAILED','CANCELLED'].includes(run.execution?.state??'')&&compute>0)
      return spans.filter(s=>s.kind!=='wait_job').reduce((sum,s)=>sum+Math.max(0,s.duration_ms),0)+compute;
    const known=spans.reduce((sum,s)=>sum+Math.max(0,s.duration_ms),0);
    return known+(spans.some(s=>s.status==='RUNNING')?Math.max(0,now-(run.observationReceivedAt??now)):0);
  }
  // Legacy executions have only terminal telemetry; never guess a timezone from SQL text.
  const analysis=(run.steps??[]).reduce((sum,step)=>{
    const telemetry=step.payload.telemetry as {elapsedMs?:number}|undefined;
    return sum+(typeof telemetry?.elapsedMs==='number'?Math.max(0,telemetry.elapsedMs):0);
  },0);
  return analysis||compute?analysis+compute:undefined;
}
export function formatAgentElapsed(ms:number):string {
  const seconds=Math.max(0,Math.floor(ms/1000)),minutes=Math.floor(seconds/60),hours=Math.floor(minutes/60);
  return hours?`${hours}小时${minutes%60}分${seconds%60}秒`:minutes?`${minutes}分${seconds%60}秒`:`${seconds}秒`;
}
