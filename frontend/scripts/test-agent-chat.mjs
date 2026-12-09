import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import { createServer } from 'vite'
import { zipSync } from 'three/addons/libs/fflate.module.js'

const window=new Window({url:'http://localhost/'})
for(const name of ['window','document','navigator','HTMLElement','Element','SVGElement','Node','Event','File'])
  Object.defineProperty(globalThis,name,{value:name==='window'?window:window[name],configurable:true})
window.HTMLDialogElement.prototype.showModal=function(){this.open=true}
window.HTMLDialogElement.prototype.close=function(){this.open=false}
const {createApp,h,nextTick,shallowRef,ssrContextKey}=await import('vue')
const {VueQueryPlugin,QueryClient}=await import('@tanstack/vue-query')
const server=await createServer({server:{middlewareMode:true,hmr:false},optimizeDeps:{noDiscovery:true,include:[]},appType:'custom'})
let app,client
try{
  const {agentAssetKind}=await server.ssrLoadModule('/src/components/agentFiles.ts')
  const {agentElapsed,formatAgentElapsed}=await server.ssrLoadModule('/src/components/agentElapsed.ts')
  assert.equal(formatAgentElapsed(703000),'11分43秒')
  assert.equal(agentElapsed({state:'RUNNING',observationReceivedAt:1000,observability:{spans:[{status:'RUNNING',duration_ms:3000}]}},2000),4000)
  assert.equal(agentElapsed({state:'WAITING_CONFIRMATION',observability:{spans:[{status:'SUCCEEDED',duration_ms:3000}]}},50000),3000,'User confirmation waiting does not inflate execution time')
  assert.equal(agentElapsed({state:'SUCCEEDED',steps:[]},50000),undefined,'Missing historical timing is not invented')
  const {effectiveAgentState,agentProcessing}=await server.ssrLoadModule('/src/components/agentState.ts')
  const {agentFailure}=await server.ssrLoadModule('/src/components/agentFailure.ts')
  assert.equal(agentFailure({state:'WAITING_INPUT',answer:'请提供高度'}),undefined,'Ordinary clarification is not a failure')
  assert.equal(agentFailure({state:'SUCCEEDED',error_message:'stale error'}),undefined,'Successful recovery hides stale failure')
  assert.match(agentFailure({state:'FAILED',error_message:'Agent model-call budget exceeded'}).reason,/调用次数上限/)
  assert.equal(agentProcessing('WAITING_CONFIRMATION'),false)
  assert.equal(effectiveAgentState({state:'WAITING_JOB',execution:{state:'SUCCEEDED'}}),'SUCCEEDED')
  assert.equal(agentElapsed({state:'WAITING_JOB',observability:{spans:[{kind:'model_call',status:'SUCCEEDED',duration_ms:1000},{kind:'wait_job',status:'RUNNING',duration_ms:9000}]},execution:{state:'SUCCEEDED',created_at:'2026-11-20T10:00:00Z',updated_at:'2026-11-20T10:00:05Z'}},999999),6000)
  assert.equal(await agentAssetKind(new File(['{}'],'building.geojson')),'BUILDINGS_GEOJSON')
  assert.equal(await agentAssetKind(new File(['xlsx'],'station.xlsx')),'BASE_STATIONS_XLSX')
  assert.equal(await agentAssetKind(new File([zipSync({'nested/building.shp':new Uint8Array([1])})],'building.zip')),'BUILDINGS_SHP_ZIP')
  assert.equal(await agentAssetKind(new File([zipSync({'manifest.json':new Uint8Array([1])})],'city.zip')),'CITY_MAP_ZIP')
  await assert.rejects(()=>agentAssetKind(new File(['text'],'unsupported.txt')))
  let rows=[{id:'old',state:'SUCCEEDED',request_json:{message:'测试对话'},answer:'完成',steps:[]}]
  let serverRun={id:'old',state:'SUCCEEDED',request_json:{message:'测试对话'},steps:[{payload:{telemetry:{elapsedMs:703000}}}]}
  let turns=[]
  let cancelFailure=false,createFailure=false,holdCancel,created=0
  const calls=[]
  globalThis.fetch=async(path,options={})=>{
    calls.push({path,options})
    let data
    if(path.endsWith('/capabilities'))data={agentEnabled:true}
    else if(path.endsWith('/agent/models'))data={defaultId:'default',models:[{id:'default',provider:'DeepSeek',model:'fixture-ds',available:true},{id:'openai',provider:'OpenAI',model:'fixture-gpt',available:true},{id:'qwen',provider:'Qwen',model:'fixture-qwen',available:false}]}
    else if(path.endsWith('/agent/budget'))data={calls:3,tokens:24000,maxCalls:100,maxTokens:2000000}
    else if(path.includes('/agent/conversations/'))data={id:'chat-one',title:'测试对话',turns,hasEarlier:false}
    else if(path.endsWith('/runs')&&options.method==='POST'){
      if(createFailure)return Response.json({code:500,msg:'提交失败'},{status:500})
      const input=JSON.parse(options.body);created++
      data=serverRun={id:created===1?'follow':`follow-${created}`,conversation_id:'chat-one',turn_number:created+1,state:'SUCCEEDED',request_json:input,answer:'延续回复'}
      turns=[...turns,data];rows=[{...data,conversation_title:'测试对话'}]
    }
    else if(/\/runs\/follow(?:-\d+)?$/.test(path))data=serverRun
    else if(path.endsWith('/cancel')){
      if(cancelFailure)return Response.json({code:409,msg:'取消被拒绝'},{status:409})
      if(holdCancel)await holdCancel
      data=serverRun={...serverRun,id:path.split('/').at(-2),state:'CANCELLED',answer:'用户取消执行'}
    }
    else if(path.endsWith('/confirm'))data=serverRun={...serverRun,id:path.split('/').at(-2),state:'WAITING_JOB',job_id:'job-one',execution:{state:'SUCCEEDED'}}
    else if(options.method==='DELETE'){rows=[];data=null}
    else if(path.endsWith('/assets'))data={id:'asset-one',filename:'building.geojson'}
    else if(path.endsWith('/runs/old'))data=serverRun
    else data=rows
    return new Response(JSON.stringify({code:200,data}),{headers:{'Content-Type':'application/json'}})
  }
  const flush=async()=>{await new Promise(resolve=>setTimeout(resolve,30));await nextTick()}
  const {AgentPanel}=await server.ssrLoadModule('/src/components/AgentPanel.tsx')
  const host=document.createElement('div');document.body.append(host)
  client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0},mutations:{gcTime:0}}})
  const open=shallowRef(true),canSubmit=shallowRef(true)
  const uiContext=shallowRef({selectedStationId:'BS-03',activeHeightM:40,activeMetric:'sinrDb',focusedUavId:'UAV1'})
  app=createApp({render:()=>h(AgentPanel,{project:'p',scene:'s',version:1,sceneName:'五山校区 v1',focusedAircraft:'UAV1',selectedStationId:'BS-03',uiContext:uiContext.value,canSubmit:canSubmit.value,open:open.value,onClose(){open.value=false},onOpenJob(){}})})
  app.provide(ssrContextKey,{modules:new Set()});app.use(VueQueryPlugin,{queryClient:client});app.mount(host);await flush();await flush()
  const drawer=host.querySelector('aside.agent-drawer'), historyTrigger=host.querySelector('.agent-history-trigger')
  const showHistory=async()=>{if(historyTrigger.getAttribute('aria-expanded')==='false'){historyTrigger.click();await nextTick()}}
  const pendingCard=()=>host.querySelector('.agent-proposal-card')
  const cardAction=text=>[...pendingCard().querySelectorAll('footer button')].find(button=>button.textContent===text)
  const editPrompt=async value=>{const input=host.querySelector('textarea');input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));await nextTick()}
  const submit=()=>host.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))
  assert.ok(drawer.querySelector('.agent-composer'));assert.equal(host.querySelector('dialog.agent-dialog'),null)
  assert.equal(drawer.dataset.expanded,'false');drawer.querySelector('.agent-width-toggle').click();await nextTick();assert.equal(drawer.dataset.expanded,'true')
  assert.equal(historyTrigger.getAttribute('aria-expanded'),'false');assert.equal(host.querySelector('.agent-history-popover').style.display,'none')
  await showHistory();assert.equal(host.querySelector('.agent-history-popover').style.display,'')
  historyTrigger.click();await nextTick();assert.equal(historyTrigger.getAttribute('aria-expanded'),'false')
  assert.match(host.querySelector('.agent-context-chips').textContent,/五山校区 v1.*BS-03.*UAV1/)
  assert.equal(host.querySelector('textarea').hasAttribute('placeholder'),false)
  assert.equal(host.querySelector('.agent-attachments'),null)
  assert.equal(host.querySelector('.agent-technical').open,false)
  assert.match(host.querySelector('.agent-technical .agent-elapsed').textContent,/用时 11分43秒/)
  assert.ok(host.querySelector('[aria-label="用户消息"] .agent-user-message'))
  assert.match(host.querySelector('[aria-label="AI 回复"] .agent-assistant-name').textContent,/AirTwin AI/)
  serverRun={id:'old',state:'RUNNING',request_json:{message:'测试对话',modelBinding:{id:'openai',provider:'OpenAI',model:'historical-env-model'}},steps:[],
    observability:{spans:[{kind:'tool_call',name:'get_project_context',status:'SUCCEEDED',duration_ms:20,trace_id:'old:0:1'},{kind:'tool_call',name:'publish_proposal',status:'RUNNING',duration_ms:28,trace_id:'old:0:2'}],
      usage:{inputTokens:0,outputTokens:0,unknownModelCalls:0},recovery:{checkpointSeq:2}}}
  client.setQueryData(['agent-run','p','old'],serverRun);await flush()
  const detailQuery=client.getQueryCache().find({queryKey:['agent-run','p','old']})
  assert.equal(detailQuery.options.refetchInterval(detailQuery),800)
  assert.match(host.querySelector('.agent-progress').textContent,/读取区域上下文完成.*校验计算方案进行中/)
  assert.doesNotMatch(host.querySelector('.agent-progress').textContent,/old:0:1|publish_proposal/)
  assert.ok(host.querySelector('.agent-technical .agent-timeline'))
  assert.equal(host.querySelector('.agent-model-select').disabled,true,'In-flight model selection is locked')
  assert.match(host.querySelector('.agent-message-model').textContent,/historical-env-model/,'Actual run model is preserved in reply metadata')
  assert.ok(host.querySelector('.agent-composer-toolbar button[aria-label="停止任务"]'))
  assert.equal(host.querySelector('.agent-task-actions button'),null,'Cancellation lives at the composer, not in the reply')
  host.querySelector('.agent-composer-toolbar button[aria-label="停止任务"]').click();await flush();await flush()
  assert.equal(calls.filter(c=>c.path.endsWith('/cancel')&&c.options.method==='POST').length,1)
  assert.ok(host.querySelector('.agent-composer-toolbar button[aria-label="发送消息"]'))
  serverRun={id:'old',state:'WAITING_CONFIRMATION',conversation_id:'chat-one',proposal_hash:'a'.repeat(64),proposal:{kind:'RADIO_MAP',sceneVersion:1,options:{heightsM:[60],gridResolutionM:25}},request_json:{message:'测试对话'},
    answer:['### 方案摘要','#### 审查','机间间隔审查：true；几何与通信审查：false','普通 true false 与 `审查：true`','下一行','',
      '- **高度**','- 网格','','1. 第一步','','| 指标 | 值 |','| --- | --- |','| SINR | 5 dB |','','```js','const ready = true;','```','<img src=x onerror=alert(1)>'].join('\n')}
  client.setQueryData(['agent-run','p','old'],serverRun);await flush()
  assert.equal(detailQuery.options.refetchInterval(detailQuery),false)
  assert.equal(host.querySelector('.agent-progress'),null)
  assert.equal(host.querySelector('dialog[open]'),null,'Pending proposals never open a modal')
  assert.equal(host.querySelector('.agent-stop'),null,'A proposal waiting for approval is not running')
  assert.match(pendingCard().querySelector('.agent-proposal-status').textContent,/等待确认 · 尚未执行/)
  assert.equal(host.querySelector('textarea').disabled,false)
  assert.equal(host.querySelector('.agent-model-select').disabled,false)
  assert.equal(calls.filter(c=>c.path.endsWith('/confirm')).length,0,'Opening approval never submits an operation')
  const markdown=pendingCard().querySelector('.agent-markdown')
  for(const selector of ['h3','h4','ul li strong','ol li','table th','table td','pre code','p br'])assert.ok(markdown.querySelector(selector),selector)
  assert.equal(markdown.querySelector('img'),null)
  assert.match(markdown.textContent,/<img src=x onerror=alert\(1\)>/)
  assert.match(markdown.textContent,/机间间隔审查：通过；几何与通信审查：未通过/)
  assert.match(markdown.textContent,/普通 true false 与 审查：true/)
  assert.equal(markdown.querySelector('pre code').textContent,'const ready = true;')
  assert.match(pendingCard().querySelector('.agent-facts').textContent,/60 m.*25 m/)
  assert.equal(pendingCard().querySelector('details').open,false)
  cardAction('修改要求').click();await nextTick()
  assert.equal(document.activeElement,host.querySelector('textarea'))
  assert.match(host.querySelector('.agent-revision-hint').textContent,/先放弃当前方案/)
  canSubmit.value=false;await nextTick();assert.equal(cardAction('确认执行').disabled,true)
  canSubmit.value=true;await nextTick()
  cardAction('确认执行').click();await flush();await flush()
  assert.equal(calls.filter(c=>c.path.endsWith('/confirm')).length,1)
  assert.equal(JSON.parse(calls.find(c=>c.path.endsWith('/confirm')).options.body).proposalHash,'a'.repeat(64))
  assert.equal(pendingCard(),null)
  assert.equal(host.querySelector('.agent-stop'),null,'A completed compute hides stop despite a lagging run state')
  assert.match(host.querySelector('.agent-task-heading').textContent,/已完成/)
  const rejected={id:'old',state:'WAITING_INPUT',request_json:{message:'生成60米热力图'},answer:'请选择更大的网格间距。',steps:[{name:'MODEL_CHECKPOINT',payload:{telemetry:{trace:[{name:'publish_proposal',error:'Radio map exceeds 100000 total cells; increase grid resolution'},{name:'ask_user'}]}}}],observability:{spans:[{kind:'tool_call',name:'publish_proposal',status:'FAILED',duration_ms:335,trace_id:'old:0:4',error_code:'TOOL_REJECTED'}],usage:{inputTokens:100,outputTokens:20,costConfigured:false,unknownModelCalls:0},recovery:{checkpointSeq:4}}}
  client.setQueryData(['agent-run','p','old'],rejected);await flush()
  assert.match(host.querySelector('[role="alert"].agent-failure-notice').textContent,/方案未通过校验/)
  assert.match(host.querySelector('.agent-failure-notice').textContent,/100,000/)
  assert.match(host.querySelector('.agent-task-heading').textContent,/未通过校验/)
  assert.match(host.querySelector('.agent-history-select small').textContent,/校验未通过/)
  assert.equal(host.querySelector('.agent-timeline').open,false,'Execution details remain collapsed while the cause stays visible')
  assert.match(host.querySelector('.agent-timeline summary').textContent,/等待补充/)
  assert.equal(host.querySelector('.agent-recovery-advice').open,false,'Verbose model advice does not crowd the error summary')
  client.setQueryData(['agent-run','p','old'],{...rejected,state:'SUCCEEDED',answer:'已完成'});await flush()
  assert.equal(host.querySelector('.agent-failure-notice'),null,'A later success removes the prominent failure')
  assert.match(host.querySelector('.agent-timeline summary').textContent,/已完成/)
  assert.doesNotMatch(host.querySelector('.agent-timeline summary').textContent,/未成功|执行失败/,'A recovered failure must not label the completed run unsuccessful')
  assert.match(host.querySelector('.agent-timeline .agent-usage-note').textContent,/此前有 1 次失败尝试，最终执行已完成/)
  assert.equal(host.querySelectorAll('.agent-timeline li[data-status="FAILED"]').length,1,'Original failed span stays in audit details')
  client.setQueryData(['agent-run','p','old'],{...rejected,state:'WAITING_JOB',execution:{state:'SUCCEEDED'},answer:'已完成'});await flush()
  assert.match(host.querySelector('.agent-timeline summary').textContent,/已完成/,'Linked computation completion takes precedence over scheduler lag')
  await showHistory();host.querySelector('.agent-remove-chat').click();await nextTick()
  await flush()
  assert.equal(host.querySelector('.agent-delete-prompt'),null)
  assert.equal(host.querySelector('.agent-delete-dialog').open,true)
  assert.match(host.querySelector('.agent-delete-dialog').textContent,/计算记录和文件会保留/)
  host.querySelector('.agent-danger-button').click();await flush();await flush()
  assert.equal(calls.filter(c=>c.options.method==='DELETE').length,1)
  assert.equal(host.querySelector('.agent-history-row'),null)
  assert.ok(host.querySelector('.agent-empty'))
  const form=host.querySelector('form'),file=new File(['{"type":"FeatureCollection","features":[]}'],'building.geojson')
  const drag=(type,files)=>{const e=new Event(type,{bubbles:true,cancelable:true});Object.defineProperty(e,'dataTransfer',{value:{types:['Files'],files,dropEffect:'copy'}});form.dispatchEvent(e);return e}
  assert.equal(drag('dragenter',[file]).defaultPrevented,true);await nextTick();assert.ok(host.querySelector('.agent-drop-overlay'))
  drag('drop',[file]);await flush();await flush()
  assert.equal(host.querySelector('.agent-drop-overlay'),null)
  assert.match(host.querySelector('.agent-file-chip').textContent,/building.geojson/)
  const uploaded=calls.find(c=>c.path.endsWith('/assets'))
  assert.equal(uploaded.options.body.get('kind'),'BUILDINGS_GEOJSON')
  assert.ok(uploaded.options.body.get('file'))
  host.querySelector('.agent-file-chip button').click();await nextTick()
  assert.equal(host.querySelector('.agent-file-chip'),null)
  assert.equal(calls.filter(c=>c.options.method==='DELETE').length,1,'Removing a draft file never deletes its persisted project asset')
  const first={id:'old',conversation_id:'chat-one',conversation_title:'测试对话',turn_number:1,state:'SUCCEEDED',request_json:{message:'测试对话'},answer:'第一轮回复'}
  serverRun=first;rows=[first];turns=[first];client.setQueryData(['agent-runs','p'],rows);await flush()
  await showHistory();host.querySelector('.agent-history-select').click();await flush();await flush()
  const modelSelect=host.querySelector('[aria-label="选择 AI 模型"]')
  assert.equal(modelSelect.value,'default');assert.equal(modelSelect.options[2].disabled,true)
  modelSelect.value='openai';modelSelect.dispatchEvent(new Event('change',{bubbles:true}));await nextTick()
  const input=host.querySelector('textarea');input.value='接着解释刚才的内容';input.dispatchEvent(new Event('input',{bubbles:true}));await nextTick()
  host.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));await flush();await flush();await flush()
  const follow=calls.find(c=>c.path.endsWith('/runs')&&c.options.method==='POST')
  assert.equal(JSON.parse(follow.options.body).modelProfile,'openai','Selected provider is submitted for this turn')
  assert.equal(JSON.parse(follow.options.body).conversationId,'chat-one','Follow-up carries durable conversation identity')
  assert.deepEqual(JSON.parse(follow.options.body).uiContext,uiContext.value,'The request snapshots the active viewport context')
  assert.equal(host.querySelectorAll('.agent-history-row').length,1,'Follow-up keeps a single sidebar entry')
  assert.equal(host.querySelectorAll('.agent-user-message').length,2,'Both user turns remain visible')
  assert.match(host.querySelector('.agent-history-turn').textContent,/第一轮回复/)
  assert.equal(host.querySelector('#agent-title').textContent,'测试对话','Conversation keeps its original title')
  host.querySelector('.agent-new-chat').click();await flush()
  assert.ok(host.querySelector('.agent-empty'),'Only New chat starts an empty conversation')
  assert.equal(host.querySelectorAll('.agent-quick-prompts button').length,4)
  host.querySelector('.agent-quick-prompts button').click();await nextTick()
  assert.match(host.querySelector('textarea').value,/当前区域/)
  await showHistory();host.querySelector('.agent-history-select').click();await flush();await flush()
  client.setQueryData(['agent-chat','p','chat-one'],{id:'chat-one',title:'测试对话',turns,hasEarlier:true});await flush()
  assert.ok(Array.from(host.querySelectorAll('button')).find(b=>b.textContent==='加载更早消息'),'History pagination survives terminal-detail caching')

  const pending=async change=>{serverRun={...serverRun,state:'WAITING_CONFIRMATION',proposal_hash:'b'.repeat(64),proposal:undefined,operation:undefined,job_id:undefined,execution:undefined,...change};client.setQueryData(['agent-run','p',serverRun.id],serverRun);await flush()}
  await pending({operation:{action:'delete_asset',arguments:{assetId:'asset-one'}}})
  assert.equal(cardAction('确认执行').disabled,true)
  const consent=pendingCard().querySelector('input[type=checkbox]')
  consent.click();await nextTick();assert.equal(cardAction('确认执行').disabled,false)
  await pending({operation:{action:'delete_asset',arguments:{assetId:'asset-two'}},proposal_hash:'c'.repeat(64)})
  assert.equal(cardAction('确认执行').disabled,true,'A changed hash requires fresh deletion consent')
  pendingCard().querySelector('input[type=checkbox]').click();await nextTick()
  cardAction('确认执行').click();await flush();await flush()
  assert.deepEqual(JSON.parse(calls.filter(c=>c.path.endsWith('/confirm')).at(-1).options.body),{proposalHash:'c'.repeat(64),acknowledgeDeletion:true})
  await pending({proposal:{kind:'RADIO_MAP',sceneVersion:1,options:{heightsM:[60]}}})
  cardAction('放弃方案').click();await flush();await flush()
  assert.equal(pendingCard(),null)
  assert.equal(host.querySelector('textarea').disabled,false)

  await pending({proposal:{kind:'RADIO_MAP',sceneVersion:1,options:{heightsM:[60]}}})
  uiContext.value={}
  await editPrompt('将覆盖高度调整为 80 米')
  assert.equal(host.querySelector('[aria-label="发送消息"]').disabled,false)
  const writes=()=>calls.filter(call=>call.options.method==='POST')
  cancelFailure=true
  const failedCancelStart=writes().length
  submit();await flush();await flush()
  assert.deepEqual(writes().slice(failedCancelStart).map(call=>call.path.split('/').pop()),['cancel'])
  assert.match(host.querySelector('.agent-action-error').textContent,/无法放弃原方案.*取消被拒绝/)
  assert.equal(host.querySelector('textarea').value,'将覆盖高度调整为 80 米')
  assert.ok(pendingCard())
  cancelFailure=false;createFailure=true
  let releaseCancel
  holdCancel=new Promise(resolve=>{releaseCancel=resolve})
  const revisionStart=writes().length
  submit();submit();await flush()
  assert.deepEqual(writes().slice(revisionStart).map(call=>call.path.split('/').pop()),['cancel'],'Send waits for the cancellation and repeated submit is locked')
  releaseCancel();holdCancel=undefined;await flush();await flush()
  assert.deepEqual(writes().slice(revisionStart).map(call=>call.path.split('/').pop()),['cancel','runs'])
  const revised=JSON.parse(writes().at(-1).options.body)
  assert.equal(revised.conversationId,'chat-one');assert.equal(revised.message,'将覆盖高度调整为 80 米')
  assert.equal(Object.hasOwn(revised,'uiContext'),false,'An empty viewport context is omitted')
  assert.notEqual(revised.requestKey,JSON.parse(follow.options.body).requestKey)
  assert.equal(pendingCard(),null,'A cancelled proposal stays cancelled if creating the revision fails')
  createFailure=false
  uiContext.value={activeHeightM:80,activeMetric:'rssDbm'}
  await nextTick()
  submit();await flush();await flush()
  assert.deepEqual(writes().slice(revisionStart).map(call=>call.path.split('/').pop()),['cancel','runs','runs'])
  assert.equal(JSON.parse(writes().at(-1).options.body).requestKey,revised.requestKey,'An ambiguous submission retry keeps the same idempotency key')
  assert.equal(Object.hasOwn(JSON.parse(writes().at(-1).options.body),'uiContext'),false,'A viewport change does not change the body of an idempotent retry')
  await showHistory()
  const escape=()=>historyTrigger.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))
  escape();await nextTick();assert.equal(historyTrigger.getAttribute('aria-expanded'),'false');assert.equal(open.value,true)
  escape();await nextTick();assert.equal(open.value,false);assert.equal(drawer.style.display,'none')
  console.log('Agent chat checks passed: dock, history, inline consent, guarded revisions, Markdown, progress, telemetry, uploads and pagination')
}finally{app?.unmount();client?.clear();await server.close();await window.happyDOM.close()}
