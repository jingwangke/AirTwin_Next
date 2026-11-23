export interface FailureRun {
  state:string;error_message?:string;execution?:{state:string;error_message?:string};
  steps?:{name:string;payload:Record<string,unknown>}[];
}
export interface AgentFailure {title:string;reason:string;tool?:string;raw?:string}
export function agentFailure(run:FailureRun):AgentFailure|undefined {
  const failed=run.state==='FAILED'||run.execution?.state==='FAILED';
  if(!failed&&run.state!=='WAITING_INPUT')return;
  const checkpoint=[...(run.steps??[])].reverse().find(step=>['MODEL_CHECKPOINT','PLATFORM_OPERATION_PROPOSED'].includes(step.name));
  const telemetry=checkpoint?.payload.telemetry as {trace?:{name:string;error?:string}[]}|undefined;
  const errors=telemetry?.trace?.filter(item=>typeof item.error==='string'&&item.error.trim());
  const last=errors?.[errors.length-1];
  const raw=run.error_message??run.execution?.error_message??last?.error;
  if(!raw&&!failed)return;
  const tool=last?.name;
  if(raw==='AGENT_DAILY_BUDGET_EXCEEDED')return {title:'今日 AI 预算已用尽',reason:'今日模型调用或 token 预算不足，本次模型请求未发出。',raw};
  const limit=raw?.match(/Radio map exceeds (\d+) total cells/i)?.[1];
  if(limit)return {title:'方案未通过校验',reason:`当前网格数量超过单次上限（${Number(limit).toLocaleString('zh-CN')} 格），尚未提交计算。`,tool,raw};
  if(/model-call budget exceeded/i.test(raw??''))return {title:'本轮任务未完成',reason:'助手已达到本轮模型调用次数上限。',tool,raw};
  return {title:failed?'本轮任务失败':tool==='publish_proposal'?'方案未通过校验':'工具调用未成功',reason:raw??'执行未能完成，服务未返回具体原因。',tool,raw};
}
