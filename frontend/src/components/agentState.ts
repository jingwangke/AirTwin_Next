const finished=(state?:string)=>!!state&&['SUCCEEDED','FAILED','CANCELLED'].includes(state);
export function effectiveAgentState(run:{state:string;execution?:{state:string}}):string {
  // A finished job is authoritative even during the scheduler's short reconciliation delay.
  if(['WAITING_JOB','CANCEL_REQUESTED'].includes(run.state)&&finished(run.execution?.state))return run.execution!.state;
  return run.state;
}
export function agentProcessing(state:string|undefined):boolean {
  return !!state&&['QUEUED','RUNNING','WAITING_JOB','CANCEL_REQUESTED'].includes(state);
}
