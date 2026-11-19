import { defineComponent, shallowRef, computed, reactive, onMounted, onScopeDispose, watch } from 'vue';
import { useQuery, useMutation, useQueryClient } from '@tanstack/vue-query';
import { X } from 'lucide-vue-next';
import { spring, pid, type Job } from '../api/spring';
import './agent.css';

interface Run {
  id:string; state:string; scene_id:string; scene_version:number; proposal_hash?:string;
  request_json:{message:string;replies?:string[];sourceJobId?:string};
  proposal?:{kind:string;sceneId:string;sceneVersion:number;options:Record<string,unknown>};
  job_id?:string;answer?:string;error_message?:string;
  execution?:Job;
  steps?:{id:number;name:string;payload:Record<string,unknown>;created_at:string}[];
}
const labels:Record<string,string>={QUEUED:'等待助手处理',RUNNING:'正在分析',WAITING_INPUT:'需要补充信息',WAITING_CONFIRMATION:'等待检查并确认',WAITING_JOB:'计算执行中',SUCCEEDED:'已完成',FAILED:'失败',CANCEL_REQUESTED:'等待计算停止',CANCELLED:'已取消'};
const terminal=(state:string)=>['SUCCEEDED','FAILED','CANCELLED'].includes(state);
const message=(e:unknown)=>e instanceof Error?e.message:'请求失败';
const kinds:Record<string,string>={VALIDATE_SCENE:'场景校验',RADIO_MAP:'无线覆盖计算',FLEET_PLAN:'多机航线规划'};
function proposalFacts(run:Run):[string,string][] {
  const p=run.proposal;if(!p)return [];
  const o=p.options, facts:[string,string][]=[['任务类型',kinds[p.kind]??p.kind],['场景版本',`v${p.sceneVersion}`]];
  for(const [key,label,unit] of [['heightsM','无线图高度','m'],['altitudeLayersM','飞行高度层','m'],['gridResolutionM','网格间距','m'],['minSinrDb','最低 SINR','dB'],['safetyMarginM','建筑安全距离','m'],['horizontalSeparationM','水平安全间距','m'],['verticalSeparationM','垂直安全间距','m'],['maxDurationSeconds','规划时间域','s']] as const){
    const value=o[key];if(typeof value==='number'||Array.isArray(value))facts.push([label,`${Array.isArray(value)?value.join(' / '):value} ${unit}`]);
  }
  if(Array.isArray(o.tasks))facts.push(['无人机数量',`${o.tasks.length} 架`]);
  if(typeof o.radioJobId==='string')facts.push(['源无线任务',o.radioJobId]);
  else if(p.kind==='FLEET_PLAN')facts.push(['无线覆盖准备','自动匹配已有结果；缺少时自动计算（最多两个计算任务）']);
  return facts;
}

export const AgentPanel=defineComponent((props:{project:string;scene:string;version?:number;sourceJob?:Job;canSubmit:boolean;onClose:()=>void;onOpenJob:(job:Job)=>void})=>{
  const dialog=shallowRef<HTMLDialogElement|null>(null),text=shallowRef(''),selected=shallowRef('');
  const cache=useQueryClient();
  const root=computed(()=>`${pid(props.project)}/agent/runs`);
  const capability=reactive(useQuery({queryKey:['agent-capabilities'],queryFn:({signal})=>spring<{agentEnabled:boolean}>('/airtwin/capabilities',{signal}),retry:false}));
  const history=reactive(useQuery(computed(()=>({queryKey:['agent-runs',props.project],queryFn:({signal}:{signal:AbortSignal})=>spring<Run[]>(root.value,{signal}),refetchInterval:8000,retry:false}))));
  const detail=reactive(useQuery(computed(()=>({queryKey:['agent-run',props.project,selected.value],enabled:!!selected.value,
    queryFn:({signal}:{signal:AbortSignal})=>spring<Run>(`${root.value}/${encodeURIComponent(selected.value)}`,{signal}),
    refetchInterval:(query:any)=>query.state.data&&!terminal(query.state.data.state)?2500:false,retry:false}))));
  let restored=false;
  watch(()=>history.data,rows=>{if(!restored&&rows){restored=true;if(rows.length)selected.value=rows[0].id;}},{immediate:true});
  let pending:{body:string;key:string}|undefined;
  const action=reactive(useMutation({mutationFn:async(input:{path:string;body?:unknown})=>spring<Run>(input.path,{method:'POST',body:input.body===undefined?undefined:JSON.stringify(input.body)}),
    onSuccess:run=>{selected.value=run.id;cache.setQueryData<Run>(['agent-run',props.project,run.id],old=>({...run,steps:run.steps??old?.steps}));void history.refetch();void detail.refetch();void cache.invalidateQueries({queryKey:['live-jobs',props.project]});},retry:false}));
  async function send(){
    if(!text.value.trim()||action.isPending)return;
    const run=detail.data;
    if(run?.state==='WAITING_INPUT'){
      await action.mutateAsync({path:`${root.value}/${run.id}/reply`,body:{message:text.value.trim()}});text.value='';return;
    }
    const source=props.sourceJob?.scene_id===props.scene&&props.sourceJob?.scene_version===props.version?props.sourceJob.id:undefined;
    const body={message:text.value.trim(),sceneId:props.scene,sceneVersion:props.version,sourceJobId:source};
    const signature=JSON.stringify(body);
    if(pending?.body!==signature)pending={body:signature,key:crypto.randomUUID()};
    await action.mutateAsync({path:root.value,body:{...body,requestKey:pending.key}});pending=undefined;text.value='';
  }
  async function openJob(id:string){const job=await spring<Job>(`${pid(props.project)}/jobs/${encodeURIComponent(id)}`);props.onOpenJob(job);props.onClose();}
  const openError=shallowRef('');
  onMounted(()=>dialog.value?.showModal());
  onScopeDispose(()=>dialog.value?.close());
  const newTask=()=>{selected.value='';text.value='';pending=undefined;action.reset();openError.value='';};
  return()=>{
    const run=detail.data,waiting=run?.state==='WAITING_INPUT';
    const composing=!selected.value||waiting;
    const execution=run?.execution;
    const stage=execution&&!terminal(execution.state)
      ? execution.stage==='PREPARING_RADIO'?`准备无线覆盖 · ${execution.stageProgress??0}%`:`计算航线 · ${execution.progress}%`
      :undefined;
    const compactAnswer=run?.job_id?run.answer?.split('来源：')[0].replace(/计算任务 [0-9a-f-]+：SUCCEEDED。/i,'计算已完成。').replaceAll('true','通过').replaceAll('false','未通过'):run?.answer;
    return <dialog ref={dialog} class="agent-dialog" aria-labelledby="agent-title" onCancel={(e:Event)=>{e.preventDefault();props.onClose();}}>
      <header><div><h2 id="agent-title">AI 助手</h2><small>描述任务，确认方案，查看结果</small></div><button type="button" aria-label="关闭 AI 助手" onClick={props.onClose}><X size={20}/></button></header>
      <div class="agent-body"><nav aria-label="助手执行历史"><button type="button" class="btn secondary" onClick={newTask}>＋ 新建任务</button>
        <small class="agent-history-label">最近任务</small>
        {history.data?.map(item=><button type="button" key={item.id} class={selected.value===item.id?'agent-selected':''} onClick={()=>{selected.value=item.id;action.reset();openError.value='';}}><span>{item.request_json.message}</span><small>{labels[item.state]??item.state}</small></button>)}
        {history.error&&<p role="alert">{message(history.error)}</p>}
      </nav><section class="agent-content" aria-live="polite">
        {capability.data?.agentEnabled===false&&<p class="agent-note">AI 服务未启用，手动计算仍可使用。</p>}
        {capability.error&&<p role="alert">{message(capability.error)}</p>}
        {selected.value&&detail.isPending&&<p>正在加载…</p>}
        {detail.error&&<p role="alert">{message(detail.error)} <button type="button" onClick={()=>void detail.refetch()}>重试</button></p>}
        {run&&<>
          <div class="agent-task-heading"><h3>{run.proposal?kinds[run.proposal.kind]??run.proposal.kind:'任务'}</h3><span class="agent-status" data-state={run.state}>{labels[run.state]??run.state}</span></div>
          <details class="agent-request"><summary>{run.request_json.message}</summary><p>{run.request_json.message}</p>{run.request_json.replies?.map((reply,i)=><p key={i}>补充：{reply}</p>)}</details>
          {waiting&&<p class="agent-answer">{run.answer}</p>}
          {stage&&<p class="agent-stage" role="status">{stage}</p>}
          {run.state==='QUEUED'&&<p class="agent-stage">等待助手处理…</p>}
          {run.state==='RUNNING'&&<p class="agent-stage">正在理解需求并准备方案…</p>}
          {run.proposal&&<section class="agent-proposal"><div class="agent-plan-caption"><b>{run.state==='WAITING_CONFIRMATION'?'请确认以下方案':'任务参数'}</b><small>场景 v{run.scene_version}{Array.isArray(run.proposal.options.tasks)?` · ${run.proposal.options.tasks.length} 架无人机`:''}</small></div>
            <dl class="agent-facts">{proposalFacts(run).slice(2).filter(([label])=>!['源无线任务','无线覆盖准备','无人机数量'].includes(label)).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            {run.proposal.kind==='FLEET_PLAN'&&!run.proposal.options.radioJobId&&run.state==='WAITING_CONFIRMATION'&&<p class="agent-plan-note">确认后自动准备无线覆盖并规划航线，无需手动创建中间任务。</p>}
            {run.state==='WAITING_CONFIRMATION'&&!props.canSubmit&&<p>当前账号没有计算提交权限。</p>}
          </section>}
          {run.state==='SUCCEEDED'&&compactAnswer&&<p class="agent-answer agent-result">{compactAnswer}</p>}
          {run.error_message&&<p role="alert" class="agent-error">{run.error_message}</p>}
          <div class="agent-task-actions">
            {run.state==='WAITING_CONFIRMATION'&&<button type="button" class="btn primary" disabled={!props.canSubmit||action.isPending} onClick={()=>action.mutate({path:`${root.value}/${run.id}/confirm`,body:{proposalHash:run.proposal_hash}})}>确认并执行</button>}
            {run.job_id&&<button type="button" class="btn primary" onClick={()=>{openError.value='';void openJob(run.job_id!).catch(e=>openError.value=message(e));}}>{run.state==='SUCCEEDED'?'查看结果':'查看计算'}</button>}
            {!terminal(run.state)&&<button type="button" class="btn secondary" disabled={action.isPending||run.state==='CANCEL_REQUESTED'} onClick={()=>action.mutate({path:`${root.value}/${run.id}/cancel`})}>取消任务</button>}
          </div>
          {openError.value&&<p role="alert">{openError.value}</p>}
          <details class="agent-technical"><summary>任务详情与执行记录</summary><dl><dt>执行编号</dt><dd>{run.id}</dd><dt>场景版本</dt><dd>v{run.scene_version}</dd></dl>
            {run.answer&&!waiting&&run.state!=='SUCCEEDED'&&<details><summary>助手说明</summary><p>{run.answer}</p></details>}
            {run.proposal&&<details><summary>完整参数</summary><pre>{JSON.stringify(run.proposal,null,2)}</pre></details>}
            <details><summary>执行记录 · {run.steps?.length??0} 步</summary><ol>{run.steps?.map(step=><li key={step.id}><b>{step.name}</b><small> {step.created_at}</small><pre>{JSON.stringify(step.payload,null,2)}</pre></li>)}</ol></details>
          </details>
        </>}
        {!selected.value&&<div class="agent-empty"><h3>需要安排什么任务？</h3><p>输入巡检点、无人机数量和约束，助手会生成可执行方案。</p><div class="agent-examples"><button type="button" class="btn secondary" onClick={()=>text.value='创建一个全新的巡检任务，不继承历史航线。请先向我确认缺少的巡检点、起终点及安全约束。'}>新建巡检</button><button type="button" class="btn secondary" onClick={()=>text.value='请校验当前场景，不运行无线计算或航线规划。'}>校验场景</button>{props.sourceJob&&<button type="button" class="btn secondary" onClick={()=>text.value='只读分析当前计算结果，引用实际字段，不创建新计算。'}>分析结果</button>}</div></div>}
        {action.error&&<p role="alert" class="agent-error">{message(action.error)}</p>}
      </section></div>
      {composing?<form onSubmit={(e:Event)=>{e.preventDefault();void send().catch(()=>{});}}><label>{waiting?'补充信息':`任务描述 · 场景 v${props.version??'—'}`}
        <textarea rows={3} maxlength={4000} disabled={action.isPending} value={text.value} onInput={(e:Event)=>text.value=(e.target as HTMLTextAreaElement).value} placeholder="描述你的巡检目标和要求…"/></label>
        <button class="btn primary" disabled={action.isPending||!text.value.trim()||(!waiting&&(!props.scene||!props.version))||capability.data?.agentEnabled!==true}>{action.isPending?'提交中…':waiting?'发送补充':'发送任务'}</button>
      </form>:run&&!terminal(run.state)?<footer class="agent-footer"><small>关闭窗口后任务仍会继续。</small></footer>:null}
    </dialog>;
  };
},{name:'AgentPanel',props:['project','scene','version','sourceJob','canSubmit','onClose','onOpenJob']});
