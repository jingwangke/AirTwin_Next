import { defineComponent, shallowRef, computed, reactive, onMounted, onScopeDispose, watch } from 'vue';
import { useQuery, useMutation, useQueryClient } from '@tanstack/vue-query';
import { X, SquarePen, Trash2, Plus, ArrowUp, Square, FileText, PanelLeftClose, PanelLeftOpen, Layers, Sparkles, Clock3 } from 'lucide-vue-next';
import { AgentDeleteDialog } from './AgentDeleteDialog';
import { AgentApprovalDialog } from './AgentApprovalDialog';
import { AgentFailureNotice } from './AgentFailureNotice';
import { agentFailure } from './agentFailure';
import { AgentChatHistory, AgentUserMessages, type ChatRequest } from './AgentChatHistory';
import { effectiveAgentState, agentProcessing } from './agentState';
import { agentElapsed, formatAgentElapsed } from './agentElapsed';
import { agentAssetKind } from './agentFiles';
import { agentModelLabel,type AgentModelCatalog } from './agentModels';
import { AgentTimeline, type AgentObservation } from './AgentTimeline';
import { spring, springAsset, springJobExport, pid, type Job, type Page, type Project, type JobExportFormat } from '../api/spring';
import { uploadProjectAsset,type ImportJob } from '../api/assetUpload';
import './agent.css';

interface Run {
  id:string; state:string; scene_id?:string; scene_version?:number; proposal_hash?:string;
  request_json:ChatRequest&{sourceJobId?:string};
  conversation_id?:string;conversation_title?:string;turn_number?:number;
  proposal?:{kind:string;sceneId:string;sceneVersion:number;options:Record<string,unknown>};
  job_id?:string;answer?:string;error_message?:string;
  execution?:Job;
  executionUnavailable?:boolean;
  attempts?:number;observability?:AgentObservation;
  observationReceivedAt?:number;
  operation?:{action:string;arguments:Record<string,unknown>};
  operation_result?:{projectDeleted?:boolean;scene?:{id:string};project?:{id:string};download?:{type:string;jobId?:string;assetId?:string;filename?:string;format?:JobExportFormat;sheets?:string[]}};
  steps?:{id:number;name:string;payload:Record<string,unknown>;created_at:string}[];
}
const labels:Record<string,string>={QUEUED:'等待助手处理',RUNNING:'正在分析',WAITING_INPUT:'需要补充信息',WAITING_CONFIRMATION:'等待确认 · 尚未执行',WAITING_JOB:'计算执行中',SUCCEEDED:'已完成',FAILED:'失败',CANCEL_REQUESTED:'等待计算停止',CANCELLED:'已取消'};
const terminal=(state:string)=>['SUCCEEDED','FAILED','CANCELLED'].includes(state);
const message=(e:unknown)=>e instanceof Error?e.message:'请求失败';
const kinds:Record<string,string>={VALIDATE_SCENE:'场景校验',RADIO_MAP:'无线覆盖计算',FLEET_PLAN:'多机航线规划',PLAN_ROUTE:'路径规划',IMPORT_BUILDINGS:'建筑导入'};
const operations:Record<string,string>={create_project:'创建项目',update_project:'修改项目',delete_project:'删除项目',create_scene:'创建场景',update_scene:'修改场景',update_station:'修改基站参数',import_base_stations:'导入基站',delete_scene:'删除场景',delete_asset:'删除文件',cancel_job:'取消计算',delete_job:'删除计算',delete_job_version:'删除计算版本',delete_job_record:'删除计算记录',submit_job:'提交计算',rerun_job:'重新计算',export_job:'导出结果',download_asset:'下载文件',download_template:'下载基站模板'};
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

export const AgentPanel=defineComponent((props:{project:string;scene:string;version?:number;sourceJob?:Job;canSubmit:boolean;onClose:()=>void;onOpenJob:(job:Job)=>void;onOpenScene?:(id:string)=>void;onOpenProject?:(id:string)=>void})=>{
  const dialog=shallowRef<HTMLDialogElement|null>(null),text=shallowRef(''),selected=shallowRef('');
  const uploadController=new AbortController(),activeImport=shallowRef<ImportJob>();onScopeDispose(()=>uploadController.abort());
  const cache=useQueryClient();
  const root=computed(()=>`${pid(props.project)}/agent/runs`);
  const budget=reactive(useQuery(computed(()=>({queryKey:['agent-budget',props.project],queryFn:({signal}:{signal:AbortSignal})=>spring<{calls:number;tokens:number;maxCalls:number;maxTokens:number}>('/airtwin/agent/budget',{signal}),retry:false}))));
  const capability=reactive(useQuery({queryKey:['agent-capabilities'],queryFn:({signal})=>spring<{agentEnabled:boolean}>('/airtwin/capabilities',{signal}),retry:false}));
  const modelCatalog=reactive(useQuery({queryKey:['agent-models'],queryFn:({signal})=>spring<AgentModelCatalog>('/airtwin/agent/models',{signal}),retry:false}));
  const modelProfile=shallowRef('');
  watch(()=>modelCatalog.data,data=>{if(data&&!modelProfile.value)modelProfile.value=data.defaultId;},{immediate:true});
  const history=reactive(useQuery(computed(()=>({queryKey:['agent-runs',props.project],queryFn:({signal}:{signal:AbortSignal})=>spring<Run[]>(root.value,{signal}),refetchInterval:(query:any)=>query.state.data?.some((r:Run)=>agentProcessing(r.state))?8000:false,retry:false}))));
  const detail=reactive(useQuery(computed(()=>({queryKey:['agent-run',props.project,selected.value],enabled:!!selected.value,
    queryFn:async({signal}:{signal:AbortSignal})=>({...await spring<Run>(`${root.value}/${encodeURIComponent(selected.value)}`,{signal}),observationReceivedAt:Date.now()}),
    refetchInterval:(query:any)=>agentProcessing(query.state.data?.state)?2500:false,retry:false}))));
  const conversationId=computed(()=>!selected.value?'':detail.data?.conversation_id??history.data?.find(r=>r.id===selected.value)?.conversation_id??'');
  watch(()=>detail.data?.id,()=>{const binding=detail.data?.request_json.modelBinding;const profile=binding?.id??detail.data?.request_json.modelProfile;if(profile)modelProfile.value=profile;});
  const chat=reactive(useQuery(computed(()=>({queryKey:['agent-chat',props.project,conversationId.value],enabled:!!conversationId.value,
    queryFn:({signal}:{signal:AbortSignal})=>spring<{id:string;title:string;turns:Run[];hasEarlier:boolean}>(`${pid(props.project)}/agent/conversations/${encodeURIComponent(conversationId.value)}`,{signal}),retry:false}))));
  const loadedTurns=shallowRef<Run[]>([]),hasEarlier=shallowRef(false),loadingEarlier=shallowRef(false);
  const mergeTurns=(rows:Run[])=>{const merged=new Map(loadedTurns.value.map(r=>[r.id,r]));rows.forEach(r=>merged.set(r.id,r));loadedTurns.value=[...merged.values()].sort((a,b)=>(a.turn_number??1)-(b.turn_number??1));};
  watch(conversationId,()=>{loadedTurns.value=[];hasEarlier.value=false;});
  watch(()=>chat.data,data=>{if(data&&data.id===conversationId.value){const oldest=loadedTurns.value[0]?.turn_number,first=data.turns[0]?.turn_number;if(oldest==null||first!=null&&oldest>=first)hasEarlier.value=data.hasEarlier;mergeTurns(data.turns);}},{immediate:true});
  async function earlier(){if(loadingEarlier.value||!loadedTurns.value.length)return;const cid=conversationId.value;loadingEarlier.value=true;try{const before=loadedTurns.value[0].turn_number??1;const page=await spring<{turns:Run[];hasEarlier:boolean}>(`${pid(props.project)}/agent/conversations/${encodeURIComponent(cid)}?beforeTurn=${before}`);if(cid===conversationId.value){mergeTurns(page.turns);hasEarlier.value=page.hasEarlier;}}catch(e){openError.value=message(e);}finally{loadingEarlier.value=false;}}
  let restored=false;
  watch(()=>history.data,rows=>{if(!restored&&rows){restored=true;if(rows.length)selected.value=rows[0].id;}},{immediate:true});
  let pending:{body:string;key:string}|undefined;
  const attachments=shallowRef<{id:string;filename:string}[]>([]),uploading=shallowRef(false),uploadError=shallowRef('');
  const approvalOpen=shallowRef(false),seenApprovals=new Set<string>();
  const fileInput=shallowRef<HTMLInputElement|null>(null),dragDepth=shallowRef(0),sidebarOpen=shallowRef(true),deleteTarget=shallowRef('');
  const downloads=new Set<string>();
  const downloadTimers=new Set<ReturnType<typeof setTimeout>>();
  const now=shallowRef(Date.now());let elapsedTimer:ReturnType<typeof setInterval>|undefined;
  watch(()=>detail.data?effectiveAgentState(detail.data):undefined,state=>{if(elapsedTimer)clearInterval(elapsedTimer);elapsedTimer=undefined;now.value=Date.now();if(agentProcessing(state))elapsedTimer=setInterval(()=>now.value=Date.now(),1000);},{immediate:true});
  watch(()=>[detail.data?.id,detail.data?.state,detail.data?.proposal_hash,deleteTarget.value],()=>{const run=detail.data;if(!run||run.state!=='WAITING_CONFIRMATION'){approvalOpen.value=false;return;}if(deleteTarget.value)return;const key=`${run.id}:${run.proposal_hash}`;if(run.proposal_hash&&!seenApprovals.has(key)){seenApprovals.add(key);approvalOpen.value=true;}},{immediate:true});
  onScopeDispose(()=>{if(elapsedTimer)clearInterval(elapsedTimer);});
  async function uploadFiles(files:File[]){
    if(uploading.value||!files.length)return;
    if(attachments.value.length+files.length>20){uploadError.value='每个任务最多20个文件';return;}
    uploading.value=true;uploadError.value='';
    const errors:string[]=[];
    try{for(const file of files){try{const body=new FormData();body.append('kind',await agentAssetKind(file));body.append('file',file);const asset=await uploadProjectAsset<{id:string;filename:string}>(props.project,file,await agentAssetKind(file),uploadController.signal,job=>activeImport.value=job);attachments.value=[...attachments.value,asset];}catch(e){errors.push(`${file.name}：${message(e)}`);}}}
    finally{uploadError.value=errors.join('\n');uploading.value=false;activeImport.value=undefined;}
  }
  const deleting=reactive(useMutation({mutationFn:(id:string)=>spring(`${root.value}/${encodeURIComponent(id)}`,{method:'DELETE'}),
    onSuccess:(_result,id)=>{const cid=history.data?.find(row=>row.id===id)?.conversation_id;if(selected.value===id||cid&&conversationId.value===cid)newTask();cache.setQueryData<Run[]>(['agent-runs',props.project],rows=>rows?.filter(row=>row.id!==id));deleteTarget.value='';void history.refetch();},retry:false}));
  async function download(run:Run){
    const item=run.operation_result?.download;if(!item)return;
    openError.value='';
    try{
      let blob:Blob,name=item.filename??'base-stations.xlsx';
      if(item.type==='job'&&item.jobId){const format=item.format??'xlsx';blob=await springJobExport(props.project,item.jobId,format,item.sheets??[],new AbortController().signal);name=`airtwin-${item.jobId}.${format}`;}
      else {const path=item.type==='template'?'/airtwin/templates/base-stations.xlsx':`${pid(props.project)}/assets/${encodeURIComponent(item.assetId??'')}/content`;blob=new Blob([await springAsset(path,undefined,350000000)]);}
      const url=URL.createObjectURL(blob);downloads.add(url);const link=document.createElement('a');link.href=url;link.download=name;link.click();
      const timer=setTimeout(()=>{URL.revokeObjectURL(url);downloads.delete(url);downloadTimers.delete(timer);},60000);downloadTimers.add(timer);
    }catch(e){openError.value=message(e);}
  }
  const action=reactive(useMutation({mutationFn:async(input:{path:string;body?:unknown})=>spring<Run>(input.path,{method:'POST',body:input.body===undefined?undefined:JSON.stringify(input.body)}),
    onSuccess:run=>{selected.value=run.id;
      if(run.operation_result?.projectDeleted){cache.setQueryData<Page<Project>>(['live-projects'],old=>old&&({...old,rows:old.rows.filter(p=>p.id!==props.project),total:Math.max(0,old.total-1)}));props.onClose();props.onOpenProject?.('');return;}
      if(detail.data?.conversation_id===run.conversation_id&&detail.data)mergeTurns([detail.data]);
      cache.setQueryData<Run>(['agent-run',props.project,run.id],old=>({...run,steps:run.steps??old?.steps}));void history.refetch();
      if(run.conversation_id)void cache.invalidateQueries({queryKey:['agent-chat',props.project,run.conversation_id]});
      void cache.invalidateQueries({predicate:q=>q.queryKey.includes(props.project)&&!String(q.queryKey[0]).startsWith('agent-')});void cache.invalidateQueries({queryKey:['live-projects']});},retry:false}));
  async function send(){
    if(!text.value.trim()||action.isPending||uploading.value||capability.data?.agentEnabled!==true)return;
    const run=detail.data;
    if(run?.state==='WAITING_INPUT'){
      const files=attachments.value.length?'\n本次已上传附件：'+JSON.stringify(attachments.value):'';
      if(text.value.trim().length+files.length>4000){uploadError.value='补充信息与附件描述合计不能超过4000字符，请缩短内容。';return;}
      await action.mutateAsync({path:`${root.value}/${run.id}/reply`,body:{message:text.value.trim()+files}});text.value='';attachments.value=[];return;
    }
    if(!modelCatalog.data?.models.some(m=>m.id===modelProfile.value&&m.available))return;
    const source=!conversationId.value&&props.sourceJob?.scene_id===props.scene&&props.sourceJob?.scene_version===props.version?props.sourceJob.id:undefined;
    const body={message:text.value.trim(),sceneId:props.scene||undefined,sceneVersion:props.scene?props.version:undefined,sourceJobId:source,assetIds:attachments.value.map(a=>a.id),conversationId:conversationId.value||undefined,modelProfile:modelProfile.value};
    const signature=JSON.stringify(body);
    if(pending?.body!==signature)pending={body:signature,key:crypto.randomUUID()};
    await action.mutateAsync({path:root.value,body:{...body,requestKey:pending.key}});pending=undefined;text.value='';attachments.value=[];
  }
  async function openJob(id:string){const job=await spring<Job>(`${pid(props.project)}/jobs/${encodeURIComponent(id)}`);props.onOpenJob(job);props.onClose();}
  const openError=shallowRef('');
  onMounted(()=>dialog.value?.showModal());
  onScopeDispose(()=>{dialog.value?.close();downloads.forEach(url=>URL.revokeObjectURL(url));downloadTimers.forEach(clearTimeout);});
  const newTask=()=>{selected.value='';text.value='';pending=undefined;action.reset();openError.value='';approvalOpen.value=false;attachments.value=[];uploadError.value='';deleteTarget.value='';};
  watch(()=>[detail.data?.id,detail.data?.state],()=>{if(detail.data&&!agentProcessing(detail.data.state))void budget.refetch();if(detail.data&&terminal(detail.data.state)&&conversationId.value){mergeTurns([detail.data]);void chat.refetch();}});
  return()=>{
    const run=detail.data,waiting=run?.state==='WAITING_INPUT';
    const state=run?effectiveAgentState(run):undefined;
    const failure=run?agentFailure(run):undefined;
    const composing=!selected.value||waiting||!!state&&terminal(state);
    const modelLocked=!!run&&!terminal(state??'');
    const modelAvailable=modelCatalog.data?.models.some(m=>m.id===modelProfile.value&&m.available);
    const execution=run?.execution;
    const stage=execution&&!terminal(execution.state)
      ? execution.stage==='PREPARING_RADIO'?`准备无线覆盖 · ${execution.stageProgress??0}%`:`${kinds[execution.kind]??'执行计算'} · ${execution.progress}%`
      :undefined;
    const compactAnswer=run?.job_id?run.answer?.split('来源：')[0].replace(/计算任务 [0-9a-f-]+：SUCCEEDED。/i,'计算已完成。').replaceAll('true','通过').replaceAll('false','未通过'):run?.answer;
    return <dialog ref={dialog} class={['agent-dialog',!sidebarOpen.value&&'agent-sidebar-hidden']} aria-labelledby="agent-title" onCancel={(e:Event)=>{e.preventDefault();props.onClose();}}>
      <aside class="agent-sidebar" aria-label="对话侧栏">
        <div class="agent-brand"><Layers size={21}/><strong>AirTwin</strong><span>AI</span><button type="button" class="agent-icon" aria-label="收起对话侧栏" onClick={()=>sidebarOpen.value=false}><PanelLeftClose size={18}/></button></div>
        <button type="button" class="agent-new-chat" disabled={uploading.value||action.isPending} onClick={newTask}><SquarePen size={17}/>新对话</button>
        <small class="agent-history-label">对话</small>
        <nav class="agent-history" aria-label="对话列表">
          {history.data?.map(item=><div key={item.conversation_id??item.id} class={['agent-history-row',(item.conversation_id?conversationId.value===item.conversation_id:selected.value===item.id)&&'agent-selected']}>
            <div class="agent-history-line"><button type="button" class="agent-history-select" title={item.conversation_title??item.request_json.message} disabled={uploading.value||action.isPending} onClick={()=>{selected.value=item.id;text.value='';attachments.value=[];uploadError.value='';action.reset();openError.value='';approvalOpen.value=false;deleteTarget.value='';}}><span>{item.conversation_title??item.request_json.message}</span><small data-attention={item.state==='FAILED'||selected.value===item.id&&!!failure}>{selected.value===item.id&&failure&&waiting?'校验未通过 · 待补充':labels[selected.value===item.id&&state?state:item.state]??item.state}</small></button>
              <button type="button" class="agent-icon agent-remove-chat" aria-label={`删除对话：${item.request_json.message}`} disabled={deleting.isPending||uploading.value||action.isPending} onClick={()=>{deleteTarget.value=deleteTarget.value===item.id?'':item.id;deleting.reset();}}><Trash2 size={15}/></button></div>
          </div>)}
          {!history.isPending&&!history.data?.length&&<p class="agent-history-empty">暂无对话</p>}
          {history.error&&<p role="alert" class="agent-error">{message(history.error)}</p>}
        </nav>
        <div class="agent-sidebar-foot"><span class="agent-online-dot"/>当前项目</div>
      </aside>
      <div class="agent-main"><header class="agent-chat-header"><div>{!sidebarOpen.value&&<button type="button" class="agent-icon" aria-label="展开对话侧栏" onClick={()=>sidebarOpen.value=true}><PanelLeftOpen size={19}/></button>}<h2 id="agent-title">{run?(chat.data?.title??history.data?.find(item=>item.conversation_id===conversationId.value)?.conversation_title??run.request_json.message):'新对话'}</h2></div><button type="button" class="agent-icon" aria-label="关闭 AI 助手" onClick={props.onClose}><X size={20}/></button></header>
      <section class={['agent-content',!selected.value&&'agent-content-empty']} aria-live="polite"><div class="agent-thread">
        {capability.data?.agentEnabled===false&&<p class="agent-note">AI 服务未启用，手动计算仍可使用。</p>}
        {capability.error&&<p role="alert">{message(capability.error)}</p>}
        {selected.value&&detail.isPending&&<p>正在加载…</p>}
        {detail.error&&<p role="alert">{message(detail.error)} <button type="button" onClick={()=>void detail.refetch()}>重试</button></p>}
        {chat.error&&<p role="alert">历史消息加载失败。<button type="button" onClick={()=>void chat.refetch()}>重试</button></p>}
        {hasEarlier.value&&<button type="button" class="btn secondary" disabled={loadingEarlier.value} onClick={()=>void earlier()}>{loadingEarlier.value?'正在加载…':'加载更早消息'}</button>}
        {run&&<AgentChatHistory turns={loadedTurns.value.filter(item=>item.id!==run.id)} onOpenJob={id=>{void openJob(id).catch(e=>openError.value=message(e));}}/>}
        {run&&<>
          <AgentUserMessages request={run.request_json}/>
          <article class="agent-assistant-message" aria-label="AI 回复"><div class="agent-elapsed" role="timer" aria-live="off"><Clock3 size={13}/><span>{agentElapsed(run,now.value)!=null?`用时 ${formatAgentElapsed(agentElapsed(run,now.value)!)}`:run.state==='QUEUED'?'等待开始':run.state==='RUNNING'?'正在计时…':'用时暂无记录'}</span></div><div class="agent-assistant-name"><Sparkles size={16}/><b>AirTwin AI</b>{run.request_json.modelBinding&&<small class="agent-message-model">{agentModelLabel(run.request_json.modelBinding)}</small>}</div>
          <div class="agent-task-heading"><h3>{run.operation?operations[run.operation.action]??run.operation.action:run.proposal?kinds[run.proposal.kind]??run.proposal.kind:'任务'}</h3><span class="agent-status" data-state={failure?'FAILED':state}>{failure&&waiting?'未通过校验 · 等待补充':labels[state!]??state}</span></div>
          {failure&&<AgentFailureNotice failure={failure}/>}
          {waiting&&(failure?<details class="agent-recovery-advice"><summary>查看助手建议</summary><p class="agent-answer">{run.answer}</p></details>:<p class="agent-answer">{run.answer}</p>)}
          {state==='WAITING_CONFIRMATION'&&<p class="agent-paused-note">方案已生成，正在等待你的确认，尚未执行。</p>}
          {stage&&<p class="agent-stage" role="status">{stage}</p>}
          {run.state==='QUEUED'&&<p class="agent-stage">等待助手处理…</p>}
          {run.state==='RUNNING'&&<p class="agent-stage">正在理解需求并准备方案…</p>}
          {run.proposal&&state!=='WAITING_CONFIRMATION'&&<section class="agent-proposal"><div class="agent-plan-caption"><b>任务参数</b><small>场景 v{run.scene_version}{Array.isArray(run.proposal.options.tasks)?` · ${run.proposal.options.tasks.length} 架无人机`:''}</small></div>
            <dl class="agent-facts">{proposalFacts(run).slice(2).filter(([label])=>!['源无线任务','无线覆盖准备','无人机数量'].includes(label)).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          </section>}
          {state==='SUCCEEDED'&&(compactAnswer||run.execution)&&<p class="agent-answer agent-result">{run.state==='SUCCEEDED'?compactAnswer:'计算已完成，可以查看结果。'}</p>}
          {!failure&&(run.error_message||run.execution?.error_message)&&<p role="alert" class="agent-error">{run.error_message??run.execution?.error_message}</p>}
          <div class="agent-task-actions">
            {state==='WAITING_CONFIRMATION'&&<button type="button" class="btn secondary" onClick={()=>{action.reset();approvalOpen.value=true;}}>查看执行方案</button>}
            {run.operation_result?.download&&<button type="button" class="btn primary" onClick={()=>void download(run)}>下载文件</button>}
            {run.operation_result?.scene&&<button type="button" class="btn secondary" onClick={()=>{props.onOpenScene?.(run.operation_result!.scene!.id);props.onClose();}}>打开场景</button>}
            {run.operation_result?.project&&<button type="button" class="btn secondary" onClick={()=>{props.onOpenProject?.(run.operation_result!.project!.id);props.onClose();}}>进入项目</button>}
            {run.job_id&&!run.executionUnavailable&&<button type="button" class="btn primary" onClick={()=>{openError.value='';void openJob(run.job_id!).catch(e=>openError.value=message(e));}}>{state==='SUCCEEDED'?'查看结果':'查看计算'}</button>}
          </div>
          {run.executionUnavailable&&<p class="agent-paused-note">关联计算记录已删除，执行历史仍然保留。</p>}
          {openError.value&&<p role="alert">{openError.value}</p>}
          {run.observability&&run.observability.spans.length>0&&<AgentTimeline key={run.id} value={run.observability} attempts={run.attempts} state={state}/>}
          <details class="agent-technical"><summary>任务详情与执行记录</summary>{budget.data&&<dl><dt>今日模型请求（UTC）</dt><dd>{budget.data.calls} / {budget.data.maxCalls}</dd><dt>今日 token（含预留）</dt><dd>{budget.data.tokens.toLocaleString()} / {budget.data.maxTokens.toLocaleString()}</dd></dl>}<dl><dt>执行编号</dt><dd>{run.id}</dd>{run.scene_version!=null&&<><dt>场景版本</dt><dd>v{run.scene_version}</dd></>}</dl>
            {run.answer&&!waiting&&run.state!=='SUCCEEDED'&&<details><summary>助手说明</summary><p>{run.answer}</p></details>}
            {run.proposal&&<details><summary>完整参数</summary><pre>{JSON.stringify(run.proposal,null,2)}</pre></details>}
            {run.operation_result&&<details><summary>操作回执</summary><pre>{JSON.stringify(run.operation_result,null,2)}</pre></details>}
            <details><summary>执行记录 · {run.steps?.length??0} 步</summary><ol>{run.steps?.map(step=><li key={step.id}><b>{step.name}</b><small> {step.created_at}</small><pre>{JSON.stringify(step.payload,null,2)}</pre></li>)}</ol></details>
          </details>
          </article>
        </>}
        {!selected.value&&<div class="agent-empty"><div class="agent-empty-mark"><Layers size={33} strokeWidth={1.35}/></div><h3>我们在 AirTwin 中做些什么？</h3></div>}
        {action.error&&<p role="alert" class="agent-error">{message(action.error)}</p>}
      </div></section>
      <div class="agent-composer-wrap"><form class={['agent-composer',dragDepth.value>0&&'agent-dragging']} onSubmit={(e:Event)=>{e.preventDefault();if(composing)void send().catch(()=>{});}}
        onDragenter={(e:DragEvent)=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();if(composing)dragDepth.value++;}}}
        onDragover={(e:DragEvent)=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();if(e.dataTransfer)e.dataTransfer.dropEffect=composing&&!uploading.value?'copy':'none';}}}
        onDragleave={(e:DragEvent)=>{e.preventDefault();dragDepth.value=Math.max(0,dragDepth.value-1);}}
        onDrop={(e:DragEvent)=>{e.preventDefault();dragDepth.value=0;if(composing)void uploadFiles(Array.from(e.dataTransfer?.files??[]));}}>
        {dragDepth.value>0&&<div class="agent-drop-overlay"><Plus size={23}/>松开以添加文件</div>}
        {activeImport.value&&['QUEUED','RUNNING'].includes(activeImport.value.state)&&<button type="button" class="btn secondary" onClick={()=>{void spring(`${pid(props.project)}/asset-imports/${activeImport.value!.id}/cancel`,{method:'POST'}).catch(e=>uploadError.value=message(e));}}>取消导入</button>}
        {!!attachments.value.length&&<div class="agent-file-chips">{attachments.value.map(a=><span key={a.id} class="agent-file-chip"><FileText size={15}/><span title={a.filename}>{a.filename}</span><button type="button" class="agent-icon" aria-label={`移除 ${a.filename}`} onClick={()=>attachments.value=attachments.value.filter(item=>item.id!==a.id)}><X size={13}/></button></span>)}</div>}
        <textarea aria-label={waiting?'补充信息':'消息'} rows={2} maxlength={4000} disabled={!composing||action.isPending} value={text.value}
          onInput={(e:Event)=>{const el=e.target as HTMLTextAreaElement;text.value=el.value;el.style.height='auto';el.style.height=`${Math.min(el.scrollHeight,160)}px`;}}
          onKeydown={(e:KeyboardEvent)=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();if(composing&&!uploading.value)void send().catch(()=>{});}}}
          onPaste={(e:ClipboardEvent)=>{if(e.clipboardData?.files.length){e.preventDefault();void uploadFiles(Array.from(e.clipboardData.files));}}}/>
        <div class="agent-composer-toolbar"><div><input ref={fileInput} type="file" multiple accept=".xlsx,.geojson,.json,.zip" class="agent-file-input" aria-label="选择文件" disabled={!composing||uploading.value} onChange={(e:Event)=>{const target=e.target as HTMLInputElement;if(target.files)void uploadFiles(Array.from(target.files));target.value='';}}/><button type="button" class="agent-icon" aria-label="添加文件" title="添加文件" disabled={!composing||uploading.value} onClick={()=>fileInput.value?.click()}><Plus size={19}/></button>{uploading.value?<span class="agent-composer-context" role="status">{activeImport.value?`地图导入 · ${activeImport.value.progress}%`:'正在上传…'}</span>:<span class="agent-composer-context">{state==='WAITING_CONFIRMATION'?'等待确认':props.version?`场景 v${props.version}`:'当前项目'}</span>}</div><div><select class="agent-composer-model agent-model-select" aria-label="选择 AI 模型" title={modelLocked?'当前任务使用的模型':'选择下一条消息使用的模型'} value={modelLocked?run?.request_json.modelBinding?.id??modelProfile.value:modelProfile.value} disabled={modelLocked||action.isPending||modelCatalog.isPending} onChange={(e:Event)=>modelProfile.value=(e.target as HTMLSelectElement).value}>
          {!modelCatalog.data&&<option value="">{modelCatalog.isError?'模型加载失败':'加载模型…'}</option>}
          {modelCatalog.data&&!modelCatalog.data.defaultId&&<option value="">未配置模型</option>}
          {modelCatalog.data?.models.map(m=><option key={m.id} value={m.id} disabled={!m.available}>{agentModelLabel(modelLocked&&run?.request_json.modelBinding?.id===m.id?run.request_json.modelBinding:m)}{!m.available?' · 未配置':''}</option>)}
        </select>{run&&agentProcessing(state)?<button type="button" class="agent-send agent-stop" aria-label={run.state==='CANCEL_REQUESTED'?'正在停止任务':'停止任务'} title="停止任务" disabled={action.isPending||run.state==='CANCEL_REQUESTED'} onClick={()=>action.mutate({path:`${root.value}/${run.id}/cancel`})}><Square size={12} fill="currentColor"/></button>:<button type="submit" class="agent-send" aria-label={waiting?'发送补充':'发送消息'} disabled={!composing||action.isPending||uploading.value||!text.value.trim()||capability.data?.agentEnabled!==true||!waiting&&!modelAvailable}><ArrowUp size={19}/></button>}</div></div>
      </form>{modelCatalog.isError&&<p role="alert" class="agent-error agent-upload-error">模型列表加载失败。<button type="button" class="agent-text-button" onClick={()=>void modelCatalog.refetch()}>重试</button></p>}{uploadError.value&&<p role="alert" class="agent-error agent-upload-error">{uploadError.value}</p>}</div>
      </div>
      <AgentDeleteDialog open={!!deleteTarget.value} title={history.data?.find(item=>item.id===deleteTarget.value)?.request_json.message} busy={deleting.isPending} error={deleting.error?message(deleting.error):undefined} onCancel={()=>deleteTarget.value=''} onConfirm={()=>deleting.mutate(deleteTarget.value)}/>
      <AgentApprovalDialog open={approvalOpen.value&&state==='WAITING_CONFIRMATION'} title={run?.operation?operations[run.operation.action]??run.operation.action:run?.proposal?kinds[run.proposal.kind]??run.proposal.kind:'执行方案'} description={run?.answer} facts={run?proposalFacts(run):[]} parameters={run?.operation?.arguments??run?.proposal?.options} deletion={run?.operation?.action.startsWith('delete_')??false} busy={action.isPending} allowed={!!run&&(!!run.operation||props.canSubmit)} error={action.error?message(action.error):undefined} onClose={()=>approvalOpen.value=false} onConfirm={acknowledged=>{if(run?.proposal_hash)action.mutate({path:`${root.value}/${run.id}/confirm`,body:{proposalHash:run.proposal_hash,acknowledgeDeletion:acknowledged}});}}/>
    </dialog>;
  };
},{name:'AgentPanel',props:['project','scene','version','sourceJob','canSubmit','onClose','onOpenJob','onOpenScene','onOpenProject']});
