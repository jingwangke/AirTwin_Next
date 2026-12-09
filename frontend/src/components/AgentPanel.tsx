import { defineComponent, shallowRef, computed, reactive, nextTick, onMounted, onScopeDispose, watch } from 'vue';
import { useQuery, useMutation, useQueryClient } from '@tanstack/vue-query';
import { X, SquarePen, Trash2, Plus, ArrowUp, Square, FileText, Maximize2, Minimize2, History, Sparkles } from 'lucide-vue-next';
import { AgentDeleteDialog } from './AgentDeleteDialog';
import { AgentProposalCard } from './AgentProposalCard';
import { AgentFailureNotice } from './AgentFailureNotice';
import { agentFailure } from './agentFailure';
import { AgentChatHistory, AgentUserMessages, type ChatRequest } from './AgentChatHistory';
import { effectiveAgentState, agentProcessing } from './agentState';
import { agentElapsed, formatAgentElapsed } from './agentElapsed';
import { agentAssetKind } from './agentFiles';
import { agentModelLabel,type AgentModelCatalog } from './agentModels';
import { AgentProgress, AgentTimeline, type AgentObservation } from './AgentTimeline';
import { renderAgentMarkdown } from './agentMarkdown';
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
const fields=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
function proposalFacts(run:Run):[string,string][] {
  const args=run.operation?.arguments??{},patch=fields(args.patch),input=run.proposal??fields(args.input);
  const facts:[string,string][]=[];
  for(const [key,label] of Object.entries({projectId:'项目',sceneId:'区域',expectedVersion:'区域版本',jobId:'计算编号',assetId:'文件编号',stationId:'基站',sectorId:'扇区',name:'名称',
    confirmation:'确认删除的项目',xM:'东向坐标 / m',yM:'北向坐标 / m',heightM:'高度 / m',azimuthDeg:'方位角 / °',mechanicalTiltDeg:'机械下倾 / °',
    electricalTiltDeg:'电子下倾 / °',txPowerDbm:'发射功率 / dBm',frequencyMhz:'频率 / MHz',bandwidthMhz:'带宽 / MHz',antennaGainDbi:'天线增益 / dBi',txPorts:'发射端口'})){
    const value=patch[key]??args[key];
    if(typeof value==='string'||typeof value==='number')facts.push([label,String(value)]);
  }
  if(Object.keys(patch).length)facts.push(['修改字段',Object.keys(patch).join('、')]);
  if(typeof input.kind==='string')facts.push(['任务类型',kinds[input.kind]??input.kind]);
  if(typeof input.sceneVersion==='number')facts.push(['场景版本',`v${input.sceneVersion}`]);
  const o=fields(input.options);
  for(const [key,label,unit] of [['heightsM','无线图高度','m'],['altitudeLayersM','飞行高度层','m'],['gridResolutionM','网格间距','m'],['minSinrDb','最低 SINR','dB'],['safetyMarginM','建筑安全距离','m'],['horizontalSeparationM','水平安全间距','m'],['verticalSeparationM','垂直安全间距','m'],['maxDurationSeconds','规划时间域','s']] as const){
    const value=o[key];if(typeof value==='number'||Array.isArray(value))facts.push([label,`${Array.isArray(value)?value.join(' / '):value} ${unit}`]);
  }
  if(Array.isArray(o.tasks))facts.push(['无人机数量',`${o.tasks.length} 架`]);
  if(typeof o.radioJobId==='string')facts.push(['源无线任务',o.radioJobId]);
  else if(run.proposal?.kind==='FLEET_PLAN')facts.push(['无线覆盖准备','自动匹配已有结果；缺少时自动计算（最多两个计算任务）']);
  return facts;
}

const pollDelay=800;
interface RunAction {path:string;body?:unknown;replaceProposal?:string}
type AgentUiContext={selectedStationId?:string;activeHeightM?:number;activeMetric?:string;focusedUavId?:string};
export const AgentPanel=defineComponent((props:{project:string;scene:string;version?:number;sourceJob?:Job;canSubmit:boolean;open?:boolean;
  sceneName?:string;focusedAircraft?:string;selectedStationId?:string;uiContext?:AgentUiContext;onClose:()=>void;onOpenJob:(job:Job)=>void;onOpenScene?:(id:string)=>void;onOpenProject?:(id:string)=>void})=>{
  const text=shallowRef(''),selected=shallowRef('');
  const expanded=shallowRef(false),historyOpen=shallowRef(false),revising=shallowRef(false);
  const composer=shallowRef<HTMLTextAreaElement|null>(null),viewport=shallowRef<HTMLElement|null>(null);
  const closeButton=shallowRef<HTMLButtonElement|null>(null),historyButton=shallowRef<HTMLButtonElement|null>(null);
  const visible=computed(()=>props.open!==false);
  const uploadController=new AbortController(),activeImport=shallowRef<ImportJob>();onScopeDispose(()=>uploadController.abort());
  const cache=useQueryClient();
  const root=computed(()=>`${pid(props.project)}/agent/runs`);
  const budget=reactive(useQuery(computed(()=>({queryKey:['agent-budget',props.project],queryFn:({signal}:{signal:AbortSignal})=>spring<{calls:number;tokens:number;maxCalls:number;maxTokens:number}>('/airtwin/agent/budget',{signal}),retry:false}))));
  const capability=reactive(useQuery({queryKey:['agent-capabilities'],queryFn:({signal})=>spring<{agentEnabled:boolean}>('/airtwin/capabilities',{signal}),retry:false}));
  const modelCatalog=reactive(useQuery({queryKey:['agent-models'],queryFn:({signal})=>spring<AgentModelCatalog>('/airtwin/agent/models',{signal}),retry:false}));
  const modelProfile=shallowRef('');
  watch(()=>modelCatalog.data,data=>{if(data&&!modelProfile.value)modelProfile.value=data.defaultId;},{immediate:true});
  const history=reactive(useQuery(computed(()=>({queryKey:['agent-runs',props.project],enabled:visible.value,queryFn:({signal}:{signal:AbortSignal})=>spring<Run[]>(root.value,{signal}),refetchInterval:(query:{state:{data?:Run[]}})=>query.state.data?.some(r=>agentProcessing(r.state))?8000:false,retry:false}))));
  const detail=reactive(useQuery(computed(()=>({queryKey:['agent-run',props.project,selected.value],enabled:visible.value&&!!selected.value,
    queryFn:async({signal}:{signal:AbortSignal})=>({...await spring<Run>(`${root.value}/${encodeURIComponent(selected.value)}`,{signal}),observationReceivedAt:Date.now()}),
    refetchInterval:(query:{state:{data?:Run}})=>query.state.data&&agentProcessing(effectiveAgentState(query.state.data))?pollDelay:false,retry:false}))));
  const conversationId=computed(()=>!selected.value?'':detail.data?.conversation_id??history.data?.find(r=>r.id===selected.value)?.conversation_id??'');
  watch(()=>detail.data?.id,()=>{const binding=detail.data?.request_json.modelBinding;const profile=binding?.id??detail.data?.request_json.modelProfile;if(profile)modelProfile.value=profile;});
  const chat=reactive(useQuery(computed(()=>({queryKey:['agent-chat',props.project,conversationId.value],enabled:visible.value&&!!conversationId.value,
    queryFn:({signal}:{signal:AbortSignal})=>spring<{id:string;title:string;turns:Run[];hasEarlier:boolean}>(`${pid(props.project)}/agent/conversations/${encodeURIComponent(conversationId.value)}`,{signal}),retry:false}))));
  const loadedTurns=shallowRef<Run[]>([]),hasEarlier=shallowRef(false),loadingEarlier=shallowRef(false);
  const mergeTurns=(rows:Run[])=>{const merged=new Map(loadedTurns.value.map(r=>[r.id,r]));rows.forEach(r=>merged.set(r.id,r));loadedTurns.value=[...merged.values()].sort((a,b)=>(a.turn_number??1)-(b.turn_number??1));};
  watch(conversationId,()=>{loadedTurns.value=[];hasEarlier.value=false;});
  watch(()=>chat.data,data=>{if(data&&data.id===conversationId.value){const oldest=loadedTurns.value[0]?.turn_number,first=data.turns[0]?.turn_number;if(oldest==null||first!=null&&oldest>=first)hasEarlier.value=data.hasEarlier;mergeTurns(data.turns);}},{immediate:true});
  async function earlier(){if(loadingEarlier.value||!loadedTurns.value.length)return;const cid=conversationId.value;loadingEarlier.value=true;try{const before=loadedTurns.value[0].turn_number??1;const page=await spring<{turns:Run[];hasEarlier:boolean}>(`${pid(props.project)}/agent/conversations/${encodeURIComponent(cid)}?beforeTurn=${before}`);if(cid===conversationId.value){mergeTurns(page.turns);hasEarlier.value=page.hasEarlier;}}catch(e){openError.value=message(e);}finally{loadingEarlier.value=false;}}
  let restored=false;
  watch(()=>history.data,rows=>{if(!restored&&rows){restored=true;if(rows.length)selected.value=rows[0].id;}},{immediate:true});
  let pending:{body:string;key:string;uiContext?:AgentUiContext}|undefined;
  const attachments=shallowRef<{id:string;filename:string}[]>([]),uploading=shallowRef(false),uploadError=shallowRef('');
  const fileInput=shallowRef<HTMLInputElement|null>(null),dragDepth=shallowRef(0),deleteTarget=shallowRef('');
  const downloads=new Set<string>();
  const downloadTimers=new Set<ReturnType<typeof setTimeout>>();
  const now=shallowRef(Date.now());let elapsedTimer:ReturnType<typeof setInterval>|undefined;
  const elapsedOpen=shallowRef(false);
  watch(()=>visible.value&&elapsedOpen.value&&detail.data?effectiveAgentState(detail.data):undefined,state=>{if(elapsedTimer)clearInterval(elapsedTimer);elapsedTimer=undefined;now.value=Date.now();if(agentProcessing(state))elapsedTimer=setInterval(()=>now.value=Date.now(),1000);},{immediate:true});
  watch(()=>detail.data?.id,()=>{elapsedOpen.value=false;});
  watch([()=>detail.data?.id,()=>detail.data?.proposal_hash],()=>{revising.value=false;});
  watch([visible,()=>detail.data?.id,()=>chat.data?.id,()=>detail.data?.state==='WAITING_CONFIRMATION'],()=>{
    if(visible.value&&viewport.value)viewport.value.scrollTop=viewport.value.scrollHeight;
  },{flush:'post'});
  watch(visible,open=>{if(open)closeButton.value?.focus();else {historyOpen.value=false;deleteTarget.value='';}},{flush:'post'});
  onMounted(()=>{if(visible.value)closeButton.value?.focus();});
  onScopeDispose(()=>{if(elapsedTimer)clearInterval(elapsedTimer);});
  async function uploadFiles(files:File[]){
    if(uploading.value||!files.length)return;
    if(attachments.value.length+files.length>20){uploadError.value='每个任务最多20个文件';return;}
    uploading.value=true;uploadError.value='';
    const errors:string[]=[];
    try{for(const file of files){try{const asset=await uploadProjectAsset<{id:string;filename:string}>(props.project,file,await agentAssetKind(file),uploadController.signal,job=>activeImport.value=job);attachments.value=[...attachments.value,asset];}catch(e){errors.push(`${file.name}：${message(e)}`);}}}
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
  const runPath=(id:string,verb:string)=>`${root.value}/${encodeURIComponent(id)}/${verb}`;
  const busy=shallowRef(false),openError=shallowRef('');
  const action=reactive(useMutation({mutationFn:async(input:RunAction)=>{
      if(input.replaceProposal){
        const id=input.replaceProposal;
        let cancelled:Run;
        try {cancelled=await spring<Run>(runPath(id,'cancel'),{method:'POST'});}
        catch(e){throw new Error(`无法放弃原方案，修改要求尚未发送。${message(e)}`);}
        // Another tab may have confirmed the proposal before this request reached the server.
        if(cancelled.id!==id||cancelled.state!=='CANCELLED'||cancelled.job_id)
          throw new Error('原方案状态已变化，修改要求尚未发送。请刷新后重试。');
        const key=['agent-run',props.project,id];
        await cache.cancelQueries({queryKey:key,exact:true});
        cache.setQueryData<Run>(key,old=>({...cancelled,steps:cancelled.steps??old?.steps,observability:cancelled.observability??old?.observability}));
        mergeTurns([cancelled]);
        void history.refetch();
      }
      return spring<Run>(input.path,{method:'POST',body:input.body===undefined?undefined:JSON.stringify(input.body)});
    },
    onSuccess:run=>{selected.value=run.id;
      if(run.operation_result?.projectDeleted){cache.setQueryData<Page<Project>>(['live-projects'],old=>old&&({...old,rows:old.rows.filter(p=>p.id!==props.project),total:Math.max(0,old.total-1)}));props.onClose();props.onOpenProject?.('');return;}
      if(detail.data?.conversation_id===run.conversation_id&&detail.data)mergeTurns([detail.data]);
      cache.setQueryData<Run>(['agent-run',props.project,run.id],old=>({...run,steps:run.steps??old?.steps,observability:run.observability??old?.observability}));void history.refetch();
      if(run.conversation_id)void cache.invalidateQueries({queryKey:['agent-chat',props.project,run.conversation_id]});
      void cache.invalidateQueries({predicate:q=>q.queryKey.includes(props.project)&&!String(q.queryKey[0]).startsWith('agent-')});void cache.invalidateQueries({queryKey:['live-projects']});},retry:false}));
  async function performAction(input:RunAction){
    busy.value=true;
    try{await action.mutateAsync(input);}finally{busy.value=false;}
  }
  function submitAction(input:RunAction){if(!busy.value)void performAction(input).catch(()=>{});}
  const composing=computed(()=>!selected.value||!!detail.data&&(['WAITING_INPUT','WAITING_CONFIRMATION'].includes(detail.data.state)||terminal(effectiveAgentState(detail.data))));
  const narrow=()=>window.matchMedia('(width < 800px)').matches;
  async function send(){
    if(!composing.value||!text.value.trim()||busy.value||uploading.value||capability.data?.agentEnabled!==true)return;
    const run=detail.data;
    openError.value='';
    if(run?.state==='WAITING_INPUT'){
      const files=attachments.value.length?'\n本次已上传附件：'+JSON.stringify(attachments.value):'';
      if(text.value.trim().length+files.length>4000){uploadError.value='补充信息与附件描述合计不能超过4000字符，请缩短内容。';return;}
      await performAction({path:runPath(run.id,'reply'),body:{message:text.value.trim()+files}});text.value='';attachments.value=[];return;
    }
    if(!modelCatalog.data?.models.some(m=>m.id===modelProfile.value&&m.available))return;
    const replaceProposal=run?.state==='WAITING_CONFIRMATION'?run.id:undefined;
    if(replaceProposal&&!conversationId.value){openError.value='未找到原对话，无法发送修改要求。请刷新对话后重试。';return;}
    const source=!conversationId.value&&props.sourceJob?.scene_id===props.scene&&props.sourceJob?.scene_version===props.version?props.sourceJob.id:undefined;
    const body={message:text.value.trim(),sceneId:props.scene||undefined,sceneVersion:props.scene?props.version:undefined,sourceJobId:source,assetIds:attachments.value.map(a=>a.id),conversationId:conversationId.value||undefined,modelProfile:modelProfile.value};
    const signature=JSON.stringify(body);
    if(pending?.body!==signature){
      const uiContext=props.uiContext&&Object.values(props.uiContext).some(value=>value!==undefined)?{...props.uiContext}:undefined;
      // Retrying the same submission must keep both its key and its original viewport snapshot.
      pending={body:signature,key:crypto.randomUUID(),uiContext};
    }
    await performAction({path:root.value,body:{...body,requestKey:pending.key,uiContext:pending.uiContext},replaceProposal});pending=undefined;text.value='';attachments.value=[];revising.value=false;
  }
  async function openJob(id:string){const job=await spring<Job>(`${pid(props.project)}/jobs/${encodeURIComponent(id)}`);props.onOpenJob(job);if(narrow())props.onClose();}
  onScopeDispose(()=>{downloads.forEach(url=>URL.revokeObjectURL(url));downloadTimers.forEach(clearTimeout);});
  function closeHistory(restoreFocus=false){historyOpen.value=false;if(restoreFocus)void nextTick(()=>historyButton.value?.focus());}
  function resetDraft(){text.value='';action.reset();openError.value='';revising.value=false;attachments.value=[];uploadError.value='';deleteTarget.value='';}
  const newTask=()=>{selected.value='';pending=undefined;resetDraft();closeHistory();void nextTick(()=>composer.value?.focus());};
  function selectConversation(id:string){if(id!==selected.value){selected.value=id;resetDraft();}closeHistory(true);}
  watch(()=>[detail.data?.id,detail.data?.state],()=>{if(detail.data&&!agentProcessing(detail.data.state))void budget.refetch();if(detail.data&&terminal(detail.data.state)&&conversationId.value){mergeTurns([detail.data]);void chat.refetch();}});
  return()=>{
    const run=detail.data,waiting=run?.state==='WAITING_INPUT';
    const state=run?effectiveAgentState(run):undefined;
    const failure=run?agentFailure(run):undefined;
    const modelLocked=!!run&&state!=='WAITING_CONFIRMATION'&&!terminal(state??'');
    const modelAvailable=modelCatalog.data?.models.some(m=>m.id===modelProfile.value&&m.available);
    const execution=run?.execution;
    const stage=execution&&!terminal(execution.state)
      ? execution.stage==='PREPARING_RADIO'?`准备无线覆盖 · ${execution.stageProgress??0}%`:`${kinds[execution.kind]??'执行计算'} · ${execution.progress}%`
      :undefined;
    const compactAnswer=run?.job_id?run.answer?.replace(/计算任务 [0-9a-f-]+：SUCCEEDED。/i,'计算已完成。'):run?.answer;
    const title=run?.operation?operations[run.operation.action]??run.operation.action:run?.proposal?kinds[run.proposal.kind]??run.proposal.kind:'执行方案';
    const conversationTitle=run?(chat.data?.title??history.data?.find(item=>item.conversation_id===conversationId.value)?.conversation_title??run.request_json.message):'新对话';
    const prompts=props.sourceJob
        ? ['总结当前参考计算的主要结果','解释这个结果的限制与数据来源','根据结果建议下一步分析']
        : props.scene ? ['检查当前区域的数据完整性','拟定无线覆盖分析方案','说明当前区域如何进行多机航迹规划']
        : ['介绍如何导入区域建筑与基站','对比无线覆盖与航迹规划的输入','如何从新项目开始建立仿真区域？'];
    if(props.selectedStationId)prompts.push(`说明基站 ${props.selectedStationId} 的扇区参数`);
    else if(props.focusedAircraft)prompts.push(`分析无人机 ${props.focusedAircraft} 的航迹`);
    const setPrompt=(prompt:string)=>{text.value=prompt;composer.value?.focus();};
    return <aside v-show={visible.value} id="workbench-copilot" class="agent-drawer" data-expanded={expanded.value} aria-label="AI 副驾驶"
      onKeydown={(e:KeyboardEvent)=>{if(e.key!=='Escape'||e.defaultPrevented||deleteTarget.value)return;e.preventDefault();e.stopPropagation();if(historyOpen.value)closeHistory(true);else props.onClose();}}>
      <header class="agent-chat-header">
        <div class="agent-header-title"><Sparkles size={16} aria-hidden="true"/><h2 id="agent-title" title={conversationTitle}>{conversationTitle}</h2></div>
        <div class="agent-header-actions">
          <button ref={historyButton} type="button" class="btn secondary agent-history-trigger" aria-expanded={historyOpen.value} aria-controls="agent-history-popover" onClick={()=>{historyOpen.value=!historyOpen.value;}}><History size={14} aria-hidden="true"/>对话历史</button>
          <button type="button" class="agent-icon agent-new-chat" title="新对话" aria-label="新对话" disabled={uploading.value||busy.value||deleting.isPending} onClick={newTask}><SquarePen size={16}/></button>
          <button type="button" class="agent-icon agent-width-toggle" aria-label={expanded.value?'恢复窄栏':'扩展副驾驶'} title={expanded.value?'恢复窄栏':'扩展副驾驶'} aria-pressed={expanded.value} onClick={()=>{expanded.value=!expanded.value;}}>{expanded.value?<Minimize2 size={16}/>:<Maximize2 size={16}/>}</button>
          <button ref={closeButton} type="button" class="agent-icon" aria-label="关闭 AI 副驾驶" title="关闭 AI 副驾驶" onClick={props.onClose}><X size={19}/></button>
        </div>
      </header>
      <div v-show={historyOpen.value} id="agent-history-popover" class="agent-history-popover">
        <nav class="agent-history" aria-label="对话列表">
          {history.data?.map(item=><div key={item.conversation_id??item.id} class={['agent-history-row',(item.conversation_id?conversationId.value===item.conversation_id:selected.value===item.id)&&'agent-selected']}>
            <div class="agent-history-line"><button type="button" class="agent-history-select" title={item.conversation_title??item.request_json.message} disabled={uploading.value||busy.value||deleting.isPending} onClick={()=>selectConversation(item.id)}><span>{item.conversation_title??item.request_json.message}</span><small data-attention={item.state==='FAILED'||selected.value===item.id&&!!failure}>{selected.value===item.id&&failure&&waiting?'校验未通过 · 待补充':labels[selected.value===item.id&&state?state:item.state]??item.state}</small></button>
              <button type="button" class="agent-icon agent-remove-chat" aria-label={`删除对话：${item.request_json.message}`} disabled={deleting.isPending||uploading.value||busy.value} onClick={()=>{deleteTarget.value=item.id;deleting.reset();}}><Trash2 size={15}/></button></div>
          </div>)}
          {!history.isPending&&!history.data?.length&&<p class="agent-history-empty">暂无对话</p>}
          {history.error&&<p role="alert" class="agent-error">{message(history.error)}</p>}
        </nav>
      </div>
      <section ref={viewport} class={['agent-content',!selected.value&&'agent-content-empty']} aria-live="polite"><div class="agent-thread">
        {capability.data?.agentEnabled===false&&<p class="agent-note">AI 服务未启用，手动计算仍可使用。</p>}
        {capability.error&&<p role="alert">{message(capability.error)}</p>}
        {selected.value&&detail.isPending&&<p>正在加载…</p>}
        {detail.error&&<p role="alert">{message(detail.error)} <button type="button" onClick={()=>void detail.refetch()}>重试</button></p>}
        {chat.error&&<p role="alert">历史消息加载失败。<button type="button" onClick={()=>void chat.refetch()}>重试</button></p>}
        {hasEarlier.value&&<button type="button" class="btn secondary" disabled={loadingEarlier.value} onClick={()=>void earlier()}>{loadingEarlier.value?'正在加载…':'加载更早消息'}</button>}
        {run&&<AgentChatHistory turns={loadedTurns.value.filter(item=>item.id!==run.id)} onOpenJob={id=>{void openJob(id).catch(e=>openError.value=message(e));}}/>}
        {run&&<>
          <AgentUserMessages request={run.request_json}/>
          <article key={run.id} class="agent-assistant-message" aria-label="AI 回复"><div class="agent-assistant-name"><Sparkles size={16}/><b>AirTwin AI</b>{run.request_json.modelBinding&&<small class="agent-message-model">{agentModelLabel(run.request_json.modelBinding)}</small>}</div>
          {state!=='WAITING_CONFIRMATION'&&<div class="agent-task-heading"><h3>{run.operation||run.proposal?title:'任务'}</h3><span class="agent-status" data-state={failure?'FAILED':state}>{failure&&waiting?'未通过校验 · 等待补充':labels[state!]??state}</span></div>}
          {failure&&<AgentFailureNotice failure={failure}/>}
          {waiting&&run.answer&&(failure?<details class="agent-recovery-advice"><summary>查看助手建议</summary><div class="agent-answer agent-markdown">{renderAgentMarkdown(run.answer)}</div></details>:<div class="agent-answer agent-markdown">{renderAgentMarkdown(run.answer)}</div>)}
          {state==='WAITING_CONFIRMATION'&&<AgentProposalCard key={`${run.id}:${run.proposal_hash}`} title={title} kind={run.proposal?.kind}
            description={run.answer} facts={proposalFacts(run)} parameters={run.operation?.arguments??run.proposal?.options}
            deletion={run.operation?.action.startsWith('delete_')??false} busy={busy.value||uploading.value} allowed={!!run.proposal_hash&&(!!run.operation||props.canSubmit)}
            onRevise={()=>{revising.value=true;composer.value?.focus();}}
            onDiscard={()=>submitAction({path:runPath(run.id,'cancel')})}
            onConfirm={acknowledgeDeletion=>{if(run.proposal_hash&&(run.operation||props.canSubmit))submitAction({path:runPath(run.id,'confirm'),body:{proposalHash:run.proposal_hash,acknowledgeDeletion}});}}/>}
          {stage&&<p class="agent-stage" role="status">{stage}</p>}
          {agentProcessing(state)&&(run.observability?.spans.length?<AgentProgress spans={run.observability.spans}/>:run.state==='RUNNING'&&<p class="agent-stage">正在理解需求并准备方案…</p>)}
          {run.proposal&&state!=='WAITING_CONFIRMATION'&&<section class="agent-proposal"><div class="agent-plan-caption"><b>任务参数</b><small>场景 v{run.scene_version}{Array.isArray(run.proposal.options.tasks)?` · ${run.proposal.options.tasks.length} 架无人机`:''}</small></div>
            <dl class="agent-facts">{proposalFacts(run).slice(2).filter(([label])=>!['源无线任务','无线覆盖准备','无人机数量'].includes(label)).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          </section>}
          {state==='SUCCEEDED'&&(compactAnswer||run.execution)&&<div class="agent-answer agent-result agent-markdown">{renderAgentMarkdown(run.state==='SUCCEEDED'?(compactAnswer??'计算已完成，可以查看结果。'):'计算已完成，可以查看结果。')}</div>}
          {!failure&&(run.error_message||run.execution?.error_message)&&<p role="alert" class="agent-error">{run.error_message??run.execution?.error_message}</p>}
          <div class="agent-task-actions">
            {run.operation_result?.download&&<button type="button" class="btn primary" onClick={()=>void download(run)}>下载文件</button>}
            {run.operation_result?.scene&&<button type="button" class="btn secondary" onClick={()=>{props.onOpenScene?.(run.operation_result!.scene!.id);if(narrow())props.onClose();}}>打开场景</button>}
            {run.operation_result?.project&&<button type="button" class="btn secondary" onClick={()=>{props.onOpenProject?.(run.operation_result!.project!.id);props.onClose();}}>进入项目</button>}
            {run.job_id&&!run.executionUnavailable&&<button type="button" class="btn primary" onClick={()=>{openError.value='';void openJob(run.job_id!).catch(e=>openError.value=message(e));}}>{state==='SUCCEEDED'?'查看结果':'查看计算'}</button>}
          </div>
          {run.executionUnavailable&&<p class="agent-paused-note">关联计算记录已删除，执行历史仍然保留。</p>}
          <details class="agent-technical" onToggle={(e:Event)=>{elapsedOpen.value=(e.currentTarget as HTMLDetailsElement).open;}}><summary>任务详情与执行记录</summary>
            <div class="agent-elapsed" role="timer" aria-live="off">{agentElapsed(run,now.value)!=null?`用时 ${formatAgentElapsed(agentElapsed(run,now.value)!)}`:run.state==='QUEUED'?'等待开始':run.state==='RUNNING'?'正在计时…':'用时暂无记录'}</div>
            {run.observability&&run.observability.spans.length>0&&<AgentTimeline value={run.observability} attempts={run.attempts} state={state}/>}
            {budget.data&&<dl><dt>今日模型请求（UTC）</dt><dd>{budget.data.calls} / {budget.data.maxCalls}</dd><dt>今日 token（含预留）</dt><dd>{budget.data.tokens.toLocaleString()} / {budget.data.maxTokens.toLocaleString()}</dd></dl>}
            <dl><dt>执行编号</dt><dd>{run.id}</dd>{run.scene_version!=null&&<><dt>场景版本</dt><dd>v{run.scene_version}</dd></>}</dl>
            {run.answer&&!waiting&&run.state!=='SUCCEEDED'&&state!=='WAITING_CONFIRMATION'&&<details><summary>助手说明</summary><div class="agent-markdown">{renderAgentMarkdown(run.answer)}</div></details>}
            {run.proposal&&state!=='WAITING_CONFIRMATION'&&<details><summary>完整参数</summary><pre>{JSON.stringify(run.proposal,null,2)}</pre></details>}
            {run.operation_result&&<details><summary>操作回执</summary><pre>{JSON.stringify(run.operation_result,null,2)}</pre></details>}
            <details><summary>执行记录 · {run.steps?.length??0} 步</summary><ol>{run.steps?.map(step=><li key={step.id}><b>{step.name}</b><small> {step.created_at}</small><pre>{JSON.stringify(step.payload,null,2)}</pre></li>)}</ol></details>
          </details>
          </article>
        </>}
        {!selected.value&&<div class="agent-empty"><h3>从当前工作台开始</h3><div class="agent-quick-prompts" aria-label="消息建议">
          {prompts.map(prompt=><button key={prompt} type="button" class="btn secondary" onClick={()=>setPrompt(prompt)}>{prompt}</button>)}
        </div></div>}
      </div></section>
      <div class="agent-composer-wrap">
        <ul class="agent-context-chips" aria-label="当前工作台上下文">
          <li title={props.sceneName}>{props.sceneName?`区域：${props.sceneName}`:'未选择区域'}</li>
          {props.sourceJob&&<li>参考任务：{kinds[props.sourceJob.kind]??props.sourceJob.kind}</li>}
          {props.selectedStationId&&<li title="可在消息中引用此基站编号">当前选中基站：{props.selectedStationId}</li>}
          {props.focusedAircraft&&<li title="可在消息中引用此无人机编号">当前选中无人机：{props.focusedAircraft}</li>}
        </ul>
        {state==='WAITING_CONFIRMATION'&&revising.value&&<p id="agent-revision-hint" class="agent-revision-hint" role="status">发送修改要求后，助手会先放弃当前方案，再按新要求生成方案。</p>}
        <form class={['agent-composer',dragDepth.value>0&&'agent-dragging']} onSubmit={(e:Event)=>{e.preventDefault();void send().catch(()=>{});}}
        onDragenter={(e:DragEvent)=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();if(composing.value&&!busy.value)dragDepth.value++;}}}
        onDragover={(e:DragEvent)=>{if(e.dataTransfer?.types.includes('Files')){e.preventDefault();if(e.dataTransfer)e.dataTransfer.dropEffect=composing.value&&!busy.value&&!uploading.value?'copy':'none';}}}
        onDragleave={(e:DragEvent)=>{e.preventDefault();dragDepth.value=Math.max(0,dragDepth.value-1);}}
        onDrop={(e:DragEvent)=>{e.preventDefault();dragDepth.value=0;if(composing.value&&!busy.value)void uploadFiles(Array.from(e.dataTransfer?.files??[]));}}>
        {dragDepth.value>0&&<div class="agent-drop-overlay"><Plus size={23}/>松开以添加文件</div>}
        {activeImport.value&&['QUEUED','RUNNING'].includes(activeImport.value.state)&&<button type="button" class="btn secondary" onClick={()=>{void spring(`${pid(props.project)}/asset-imports/${activeImport.value!.id}/cancel`,{method:'POST'}).catch(e=>uploadError.value=message(e));}}>取消导入</button>}
        {!!attachments.value.length&&<div class="agent-file-chips">{attachments.value.map(a=><span key={a.id} class="agent-file-chip"><FileText size={15}/><span title={a.filename}>{a.filename}</span><button type="button" class="agent-icon" aria-label={`移除 ${a.filename}`} onClick={()=>attachments.value=attachments.value.filter(item=>item.id!==a.id)}><X size={13}/></button></span>)}</div>}
        <textarea ref={composer} aria-label={waiting?'补充信息':'消息'} aria-describedby={state==='WAITING_CONFIRMATION'&&revising.value?'agent-revision-hint':undefined} rows={2} maxlength={4000} disabled={!composing.value||busy.value} value={text.value}
          onInput={(e:Event)=>{const el=e.target as HTMLTextAreaElement;text.value=el.value;el.style.height='auto';el.style.height=`${Math.min(el.scrollHeight,160)}px`;}}
          onKeydown={(e:KeyboardEvent)=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();if(composing.value&&!uploading.value)void send().catch(()=>{});}}}
          onPaste={(e:ClipboardEvent)=>{if(composing.value&&!busy.value&&e.clipboardData?.files.length){e.preventDefault();void uploadFiles(Array.from(e.clipboardData.files));}}}/>
        <div class="agent-composer-toolbar"><div><input ref={fileInput} type="file" multiple accept=".xlsx,.geojson,.json,.zip" class="agent-file-input" aria-label="选择文件" disabled={!composing.value||uploading.value} onChange={(e:Event)=>{const target=e.target as HTMLInputElement;if(target.files)void uploadFiles(Array.from(target.files));target.value='';}}/><button type="button" class="agent-icon" aria-label="添加文件" title="添加文件" disabled={!composing.value||uploading.value} onClick={()=>fileInput.value?.click()}><Plus size={19}/></button>{uploading.value?<span class="agent-composer-context" role="status">{activeImport.value?`地图导入 · ${activeImport.value.progress}%`:'正在上传…'}</span>:<span class="agent-composer-context">{state==='WAITING_CONFIRMATION'?'等待确认':props.version?`场景 v${props.version}`:'当前项目'}</span>}</div><div><select class="agent-composer-model agent-model-select" aria-label="选择 AI 模型" title={modelLocked?'当前任务使用的模型':'选择下一条消息使用的模型'} value={modelLocked?run?.request_json.modelBinding?.id??modelProfile.value:modelProfile.value} disabled={modelLocked||busy.value||modelCatalog.isPending} onChange={(e:Event)=>modelProfile.value=(e.target as HTMLSelectElement).value}>
          {!modelCatalog.data&&<option value="">{modelCatalog.isError?'模型加载失败':'加载模型…'}</option>}
          {modelCatalog.data&&!modelCatalog.data.defaultId&&<option value="">未配置模型</option>}
          {modelCatalog.data?.models.map(m=><option key={m.id} value={m.id} disabled={!m.available}>{agentModelLabel(modelLocked&&run?.request_json.modelBinding?.id===m.id?run.request_json.modelBinding:m)}{!m.available?' · 未配置':''}</option>)}
        </select>{run&&agentProcessing(state)?<button type="button" class="agent-send agent-stop" aria-label={run.state==='CANCEL_REQUESTED'?'正在停止任务':'停止任务'} title="停止任务" disabled={busy.value||run.state==='CANCEL_REQUESTED'} onClick={()=>submitAction({path:runPath(run.id,'cancel')})}><Square size={12} fill="currentColor"/></button>:<button type="submit" class="agent-send" aria-label={waiting?'发送补充':'发送消息'} disabled={!composing.value||busy.value||uploading.value||!text.value.trim()||capability.data?.agentEnabled!==true||!waiting&&!modelAvailable}><ArrowUp size={19}/></button>}</div></div>
      </form>
      {(action.error||openError.value)&&<p role="alert" class="agent-error agent-action-error">{action.error?message(action.error):openError.value}</p>}
      {modelCatalog.isError&&<p role="alert" class="agent-error agent-upload-error">模型列表加载失败。<button type="button" class="agent-text-button" onClick={()=>void modelCatalog.refetch()}>重试</button></p>}{uploadError.value&&<p role="alert" class="agent-error agent-upload-error">{uploadError.value}</p>}
      </div>
      <AgentDeleteDialog open={!!deleteTarget.value} title={history.data?.find(item=>item.id===deleteTarget.value)?.request_json.message} busy={deleting.isPending} error={deleting.error?message(deleting.error):undefined} onCancel={()=>deleteTarget.value=''} onConfirm={()=>deleting.mutate(deleteTarget.value)}/>
    </aside>;
  };
},{name:'AgentPanel',props:['project','scene','version','sourceJob','canSubmit','open','sceneName','focusedAircraft','selectedStationId','uiContext','onClose','onOpenJob','onOpenScene','onOpenProject']});
