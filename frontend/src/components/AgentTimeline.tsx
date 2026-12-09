import { defineComponent } from 'vue';
export interface AgentObservation {
  spans:{execution_round:number;seq:number;kind:string;name:string;status:string;duration_ms:number;prompt_tokens:number;completion_tokens:number;tokens_known:boolean;error_code?:string;trace_id:string}[];
  usage:{inputTokens:number;outputTokens:number;unknownModelCalls:number;estimatedCost:number|null;knownCost:number|null;currency:string;costConfigured:boolean};
  recovery:{checkpointSeq:number};
}
const status:Record<string,string>={RUNNING:'进行中',SUCCEEDED:'完成',FAILED:'失败',INTERRUPTED:'已中断',CANCELLED:'已取消'};
const kinds:Record<string,string>={model_call:'模型请求',tool_call:'工具调用',wait_job:'等待计算'};
const toolLabels:Record<string,string>={platform_query:'查询工作台数据',get_project_context:'读取区域上下文',find_compatible_radio_map:'匹配已有无线图',
  get_mission_context:'读取航迹任务',plan_inspection:'准备巡检规划',get_job_details:'读取计算参数',get_result_summary:'汇总计算结果',
  ask_user:'检查所需信息',publish_proposal:'校验计算方案',propose_platform_operation:'校验工作台操作',finish_analysis:'整理分析结论',answer_question:'整理回复'};
export const AgentProgress=defineComponent((props:{spans:AgentObservation['spans']})=>()=> <ol class="agent-progress" aria-label="实时执行步骤">
  {props.spans.map(span=><li key={span.trace_id} data-status={span.status}>
    <span class="agent-progress-mark" aria-hidden="true">{span.status==='SUCCEEDED'?'✓':span.status==='FAILED'?'!':'·'}</span>
    <span>{span.kind==='model_call'?'分析请求':span.kind==='wait_job'?'等待仿真计算':toolLabels[span.name]??'处理工作台数据'}</span>
    <small>{status[span.status]??'等待处理'}</small>
  </li>)}
</ol>,{name:'AgentProgress',props:['spans']});
const duration=(ms:number)=>ms<1000?`${ms} ms`:`${(ms/1000).toFixed(2)} s`;
export const AgentTimeline=defineComponent((props:{value:AgentObservation;attempts?:number;state?:string})=>()=>{
  const data=props.value,usage=data.usage,max=Math.max(1,...data.spans.map(s=>s.duration_ms)),failed=data.spans.filter(s=>s.status==='FAILED').length;
  return <details class="agent-timeline"><summary><span>执行记录 {props.state==='SUCCEEDED'?<strong class="agent-timeline-success">· 已完成</strong>:props.state==='FAILED'?<strong class="agent-error">· 执行失败</strong>:props.state==='WAITING_INPUT'&&failed>0?<strong class="agent-error">· 等待补充</strong>:null}</span><span>{usage.inputTokens+usage.outputTokens} tokens{(props.attempts??1)>1?` · 恢复 ${(props.attempts??1)-1} 次`:''}</span></summary>
    {failed>0&&<p class="agent-usage-note">{props.state==='SUCCEEDED'?`此前有 ${failed} 次失败尝试，最终执行已完成。`:`历史失败尝试：${failed} 次`}</p>}
    <div class="agent-usage"><span>输入 {usage.inputTokens} / 输出 {usage.outputTokens}</span><span>{usage.estimatedCost!=null?`估算 ${usage.estimatedCost.toFixed(6)} ${usage.currency}`:usage.costConfigured?'费用不完整':'费率未配置'}</span></div>
    {usage.unknownModelCalls>0&&<p class="agent-usage-note">{usage.unknownModelCalls} 次请求未取得完整用量，token 与费用仅包含已知部分。</p>}
    <ol>{data.spans.map(s=><li key={s.trace_id} data-status={s.status}><div class="agent-span-title"><b>{kinds[s.kind]??s.kind}</b><span>{status[s.status]??s.status}</span><small>{s.status==='RUNNING'?'…':duration(s.duration_ms)}</small></div>
      <div class="agent-span-bar"><i style={{width:`${Math.max(2,s.duration_ms/max*100)}%`}}/></div>
      <div class="agent-span-meta"><code>{s.name}</code>{s.kind==='model_call'&&<span>{s.tokens_known?`${s.prompt_tokens+s.completion_tokens} tokens`:'用量未知'}</span>}{s.error_code&&<strong>{s.error_code}</strong>}</div>
      <small class="agent-span-trace">{s.trace_id}</small>
    </li>)}</ol><small>检查点 #{data.recovery.checkpointSeq}</small>
  </details>;
},{name:'AgentTimeline',props:['value','attempts','state']});
