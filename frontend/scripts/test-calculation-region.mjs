import assert from 'node:assert/strict'
import {Window} from 'happy-dom'
import {createServer} from 'vite'
const window=new Window({url:'http://localhost/'})
for(const name of ['window','document','navigator','HTMLElement','Element','SVGElement','Node','Event','File'])
  Object.defineProperty(globalThis,name,{value:name==='window'?window:window[name],configurable:true})
const {createApp,h,shallowRef,nextTick,ssrContextKey}=await import('vue')
const {QueryClient,VueQueryPlugin}=await import('@tanstack/vue-query')
const server=await createServer({server:{middlewareMode:true},optimizeDeps:{noDiscovery:true,include:[]},appType:'custom'})
let app
const requests=[],writes=[]
const documents={
  a:{id:'a',version:2,current_version:2,document:{name:'区域 A',bounds:{widthM:400,lengthM:400,maxAltitudeM:200,originLongitude:113,originLatitude:23},baseStations:[]}},
  b:{id:'b',version:7,current_version:7,document:{name:'区域 B',bounds:{widthM:600,lengthM:900,maxAltitudeM:200,originLongitude:114,originLatitude:24},baseStations:[]}},
}
const previousFetch=globalThis.fetch
const respond=data=>Response.json({code:200,data})
globalThis.fetch=async(path,options)=>{
  const url=new URL(path,'http://localhost')
  requests.push(url.pathname)
  if(url.pathname.endsWith('/scenes/a'))return respond(documents.a)
  if(url.pathname.endsWith('/scenes/b'))return respond(documents.b)
  if(url.pathname.endsWith('/jobs')&&options?.method==='POST') {
    const input=JSON.parse(options.body);writes.push(input)
    return respond({id:'new-record',scene_id:input.sceneId,scene_version:input.sceneVersion,kind:input.kind,state:'QUEUED'})
  }
  throw Error(`Unexpected fixture request: ${url.pathname}`)
}
const waitFor=async find=>{for(let i=0;i<100;i++){await nextTick();if(find())return;await new Promise(r=>setTimeout(r,10))}assert.fail('Calculation dialog did not settle')}
try {
  const {NewCalculationDialog}=await server.ssrLoadModule('/src/components/NewCalculationDialog.tsx')
  const selected=shallowRef(''),kind=shallowRef(''),submitted=shallowRef(null)
  const host=document.createElement('div');document.body.append(host)
  const scenes=[{id:'a',name:'区域 A',current_version:2},{id:'b',name:'区域 B',current_version:7}]
  const client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0},mutations:{gcTime:0}}})
  app=createApp({render:()=>h(NewCalculationDialog,{
    project:'p',scene:selected.value,version:documents[selected.value]?.version??0,regionName:documents[selected.value]?.document.name??'',
    scenes,kind:kind.value,onKindChange:value=>kind.value=value,onSelectRegion:id=>selected.value=id,
    onReloadScenes:()=>{},onImportRegion:()=>{},onClose:()=>{},onPreview:()=>{},onSubmitted:job=>submitted.value=job,
  })})
  app.provide(ssrContextKey,{modules:new Set()});app.use(VueQueryPlugin,{queryClient:client});app.mount(host)
  await nextTick()
  assert.equal(host.querySelector('[aria-label=新建计算任务类型]').disabled,true,'An empty project can open the dialog before choosing a scene')
  assert.equal(requests.length,0,'No empty scene request')
  const select=id=>{const el=host.querySelector('[aria-label=本次计算仿真区域]');el.value=id;el.dispatchEvent(new Event('change'))}
  select('a');await waitFor(()=>host.textContent.includes('未配置基站'))
  const task=host.querySelector('[aria-label=新建计算任务类型]');task.value='VALIDATE_SCENE';task.dispatchEvent(new Event('change'))
  await waitFor(()=>host.querySelector('form.task-setup'))
  const oldForm=host.querySelector('form.task-setup')
  select('b');await waitFor(()=>host.querySelector('form.task-setup')&&host.querySelector('form.task-setup')!==oldForm)
  assert.match(host.querySelector('.new-calculation-region').textContent,/区域 B · v7/)
  host.querySelector('form.task-setup').dispatchEvent(new Event('submit',{cancelable:true}))
  await waitFor(()=>submitted.value)
  assert.equal(writes.length,1)
  assert.equal(writes[0].sceneId,'b','Submission binds to the selected calculation region, not the previous one')
  assert.equal(writes[0].sceneVersion,7)
  assert.equal(writes[0].kind,'VALIDATE_SCENE')
  assert.equal(documents.a.version,2,'Other region remains unchanged')
  assert.ok(!('recordId' in writes[0]),'New calculations do not rewrite a historical record')
  app.unmount();app=undefined;client.clear()
  console.log('Calculation region selection, empty-state gating, form reset and immutable submission checks passed.')
} finally {app?.unmount();globalThis.fetch=previousFetch;await server.close();await window.happyDOM.abort()}
