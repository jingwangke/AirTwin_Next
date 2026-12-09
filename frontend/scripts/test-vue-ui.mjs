import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import { createServer } from 'vite'
import { zipSync } from 'three/addons/libs/fflate.module.js'

const window = new Window({ url: 'http://localhost/' })
for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'Element', 'SVGElement', 'Node', 'Event', 'File']) {
  Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true })
}
globalThis.cancelAnimationFrame=window.cancelAnimationFrame.bind(window)
const { createApp, h, shallowRef, nextTick, ssrContextKey } = await import('vue')
const server = await createServer({ server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true, include: [] }, appType: 'custom' })
try {
  const { FilePicker } = await server.ssrLoadModule('/src/components/FilePicker.tsx')
  const file = shallowRef(null)
  const disabled = shallowRef(false)
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render: () => h(FilePicker, {
    label: '建筑', hint: 'GeoJSON', accept: '.geojson', file: file.value,
    disabled: disabled.value, onChange: value => { file.value = value },
  }) })
  app.provide(ssrContextKey, { modules: new Set() })
  app.mount(host)
  assert.match(host.textContent, /选择文件/)
  file.value = new File(['{}'], 'campus.geojson')
  disabled.value = true
  await nextTick()
  assert.match(host.textContent, /campus.geojson/)
  assert.equal(host.querySelector('input').disabled, true)
  assert.equal(host.querySelector('label').htmlFor, host.querySelector('input').id)
  app.unmount()

  const { TaskId } = await server.ssrLoadModule('/src/components/TaskId.tsx')
  const id = shallowRef('job-one')
  const app2 = createApp({ render: () => h(TaskId, { id: id.value }) })
  app2.provide(ssrContextKey, { modules: new Set() })
  app2.mount(host)
  assert.equal(host.querySelector('input').value, 'job-one')
  id.value = 'job-two'
  await nextTick()
  assert.equal(host.querySelector('input').value, 'job-two')
  host.querySelector('button').click()
  await new Promise(resolve => setTimeout(resolve, 20))
  await nextTick()
  assert.match(host.querySelector('[role=status]').textContent, /已复制|已选中/)
  app2.unmount()
  assert.equal(host.childElementCount, 0)
  const { AppDialog, confirmDialog } = await server.ssrLoadModule('/src/components/AppDialog.tsx')
  const app3=createApp(AppDialog)
  app3.provide(ssrContextKey,{modules:new Set()})
  app3.mount(host)
  const pending=confirmDialog('确认删除测试记录？')
  await nextTick()
  assert.ok(host.querySelector('[role=alertdialog]'))
  assert.equal(host.querySelector('input'),null)
  host.querySelector('[data-cancel]').click()
  assert.equal(await pending,false)
  const accepted=confirmDialog('确认操作')
  await nextTick()
  host.querySelector('footer .primary').click()
  assert.equal(await accepted,true)
  app3.unmount()
  const {JobOutcome}=await server.ssrLoadModule('/src/components/JobOutcome.tsx')
  const job=shallowRef({kind:'VALIDATE_SCENE',state:'SUCCEEDED',result:{valid:true,buildingCount:0,stationCount:7,warnings:['投影警告']}})
  const app4=createApp({render:()=>h(JobOutcome,{job:job.value,value:job.value.result,buildings:[{height:4,rings:[[[20,10],[22,10],[22,14]]]}]})})
  app4.provide(ssrContextKey,{modules:new Set()})
  app4.mount(host)
  assert.match(host.textContent,/区域校验报告/)
  assert.match(host.textContent,/基站：7/)
  assert.match(host.textContent,/投影警告/)
  job.value={kind:'VALIDATE_SCENE',state:'FAILED',error_message:'建筑坐标无效'}
  await nextTick()
  assert.match(host.textContent,/区域校验失败/)
  assert.match(host.textContent,/建筑坐标无效/)
  job.value={kind:'RADIO_MAP',state:'QUEUED'}
  await nextTick()
  assert.equal(host.querySelector('.map-placeholder'),null)
  assert.equal(host.querySelector('input[type=range]'),null)
  job.value={kind:'FLEET_PLAN',state:'SUCCEEDED',result:{paths:[{uavId:'UAV1',points:[[0,0,20],[100,40,20]],timesSeconds:[0,10]}]}}
  await nextTick()
  assert.ok(host.querySelector('input[aria-label=回放时刻]'))
  assert.ok(host.querySelector('.trajectory-buildings'))
  assert.equal(host.querySelector('.trajectory-selected-position'),null)
  host.querySelector('.trajectory-legend button:nth-child(2)').click()
  await nextTick()
  assert.match(host.querySelector('.trajectory-selected-position').textContent,/UAV1.*H 20.0/)
  assert.equal(host.querySelectorAll('.trajectory-focus-label').length,1)
  app4.unmount()
  const { LivePage }=await server.ssrLoadModule('/src/pages/LivePage.tsx')
  const { VueQueryPlugin, QueryClient }=await import('@tanstack/vue-query')
  const record={id:'job-one',kind:'VALIDATE_SCENE',state:'SUCCEEDED',scene_id:'s',scene_version:1,result:{valid:true}}
  const {formatJobTime,jobTimeMillis}=await server.ssrLoadModule('/src/api/jobTime.ts')
  assert.equal(formatJobTime('2026-11-12T11:44:49.058Z',true),'2026-11-12 19:44:49')
  assert.equal(formatJobTime('2026-11-12T16:00:00Z'),'2026-11-13 00:00')
  assert.equal(formatJobTime('2026-11-12T19:44:49+08:00'),'2026-11-12 19:44')
  assert.equal(formatJobTime('2026-11-12 11:44:49'),undefined)
  assert.ok(Number.isNaN(jobTimeMillis('2026-11-12T11:44:49')))
  const radio={id:'radio-one',kind:'RADIO_MAP',state:'SUCCEEDED',scene_id:'s',scene_version:1,created_at:'2026-11-12T01:15:00Z',result:{
    engine:'sionna-rt-2.0.1-cpu',gridResolutionM:25,radioLayerSchemaVersion:3,communicationRiskRule:{highBelowRssDbm:-100},
    layers:[{heightM:120,cellCenters:[[12.5,12.5,120],[37.5,12.5,120],[62.5,12.5,120]],rssDbm:[-90,-105,null],sinrDb:[10,0,null],samplingCoverage:{indoorExcluded:0}}]}}
  const fleet={id:'fleet-one',kind:'FLEET_PLAN',state:'QUEUED',progress:0,scene_id:'s',scene_version:1}
  const planningRadio={...radio,id:'planning-radio',result:{...radio.result,sceneSha256:'planning-snapshot',
    layers:[20,40].map(heightM=>({heightM,cellCenters:[[12.5,12.5,heightM],[37.5,12.5,heightM],[12.5,37.5,heightM],[37.5,37.5,heightM]],
      rssDbm:[-75,-85,-90,-99],sinrDb:[12,8,4,1]}))}}
  let planningRadioReads=0
  const fleetOptions={altitudeLayersM:[60,100],autoDepotHeightM:60,gridResolutionM:25,speedMps:10,maxDurationSeconds:600,minSinrDb:-8,
    presenceMode:'mission-active',tasks:[{uavId:'UAV1',earliestDepartureSeconds:0},{uavId:'UAV2',earliestDepartureSeconds:12}],
    unassignedWaypoints:[{id:'P1',position:[40,50,100],dwellSeconds:5}],noFlyZones:[{xM:45,yM:10,radiusM:5,minAltitudeM:20,maxAltitudeM:120}]}
  const recordsFixture=[record,radio,fleet], writes=[], rerunSources=[], deletedRecords=[], deletedVersions=[]
  const respond=data=>Response.json({code:200,data})
  const originalFetch=globalThis.fetch
  let sceneWrites=0, cityUploaded=false, importedScene, cityReads=0
  const cityMapFixture=zipSync({'manifest.json':new TextEncoder().encode(JSON.stringify({
    format:'airtwin-city-map-v1',version:2,mapName:'广州地图',origin_wgs84:[113,23],
    meters_per_longitude_degree:102281,meters_per_latitude_degree:111320,
    tiles:[{id:'0_0',bounds_m:[0,0,12000,10000]}],
  }))})
  let stationVersion=0, rejectStationSave=false
  const stationWrites=[], stationRevisions=new Map()
  let operationGrants=['*:*:*']
  let captchaReads=0,loginRequest
  globalThis.fetch=async(path,request)=>{
    const url=new URL(path,'http://localhost')
    if(url.pathname.endsWith('/captchaImage'))return respond({captchaEnabled:true,uuid:`captcha-${++captchaReads}`,img:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mNgAAAAAgABSK+kcQAAAABJRU5ErkJggg=='})
    if(url.pathname.endsWith('/login')){loginRequest=JSON.parse(request.body);return respond({token:'test-token'})}
    if(url.pathname.endsWith('/airtwin/permissions'))return respond(operationGrants)
    if(url.pathname.endsWith('/job-events'))return new Response('event: heartbeat\ndata: {}\n\n',{headers:{'Content-Type':'text/event-stream'}})
    if(url.pathname.endsWith('/projects'))return respond({rows:[{id:'p',name:'研究项目'}],total:1})
    if(url.pathname.endsWith('/scenes')&&request?.method==='POST') {
      sceneWrites++;importedScene={document:JSON.parse(request.body)}
      return respond({id:'scene-new',version:1,current_version:1,document:importedScene.document})
    }
    if(url.pathname.endsWith('/scenes'))return respond({rows:[{id:'s',name:'五山校区',current_version:stationVersion||1},
      ...(importedScene?[{id:'scene-new',name:importedScene.document.name,current_version:1}]:[])],total:importedScene?2:1})
    if(url.pathname.endsWith('/scenes/scene-new'))return respond({id:'scene-new',version:1,current_version:1,document:importedScene.document})
    if(url.pathname.endsWith('/scenes/s')&&stationVersion) {
      if(request?.method==='PUT'){
        const input=JSON.parse(request.body)
        stationWrites.push(input)
        if(rejectStationSave||input.expectedVersion!==stationVersion)return Response.json({code:409})
        stationRevisions.set(++stationVersion,input.document)
      }
      const version=Number(url.searchParams.get('version')??stationVersion)
      return respond({id:'s',version,current_version:stationVersion,document:stationRevisions.get(version)})
    }
    if(url.pathname.endsWith('/scenes/s')&&request?.method==='PUT'){sceneWrites++;importedScene=JSON.parse(request.body);return respond({id:'s'})}
    if(url.pathname.endsWith('/scenes/s'))return respond({
      version:Number(url.searchParams.get('version')??1),
      document:{name:'五山校区',baseStations:[{id:'BS1',name:'基站 1',xM:25,yM:25,heightM:15,sectors:[{}]}],
        bounds:{widthM:75,lengthM:75,maxAltitudeM:200,originLongitude:113,originLatitude:23}},
    })
    if(url.pathname.endsWith('/assets')&&request?.method==='POST'){
      if(request.body.get('kind')==='CITY_MAP_ZIP'){cityUploaded=true;return respond({id:'city-map'})}
      return respond({id:'uploaded'})
    }
    if(url.pathname.endsWith('/assets'))return respond({rows:cityUploaded?[{id:'city-map',kind:'CITY_MAP_ZIP',filename:'guangzhou.zip'}]:[],total:Number(cityUploaded)})
    if(url.pathname.endsWith('/assets/city-map/content')){
      cityReads++
      return new Response(cityMapFixture,{headers:{'Content-Type':'application/octet-stream'}})
    }
    if(url.pathname.endsWith('/imports/city-maps/city-map/regions'))return respond({
      name:'广州地图',extent:{west:113,south:23,east:113.1,north:23.1},regions:[{id:'wushan',name:'五山校区'}],
    })
    if(url.pathname.endsWith('/imports/buildings/city-map/preview')&&url.searchParams.get('region')==='wushan')return respond({
      bounds:{widthM:75,lengthM:75,maxAltitudeM:200,originLongitude:113,originLatitude:23},
      geometrySettings:{inputCoordinates:'WGS84',heightField:'height_m'},buildingCount:10,warnings:[],
    })
    if(url.pathname.endsWith('/imports/base-stations/uploaded/preview'))return respond({document:JSON.parse(request.body),warnings:[]})
    const rerun=url.pathname.match(/\/jobs\/([^/]+)\/rerun$/)
    if((url.pathname.endsWith('/jobs')||rerun)&&request?.method==='POST'){
      const body=JSON.parse(request.body); writes.push(body)
      const result={id:`rerun-${writes.length}`,kind:body.kind,state:'QUEUED',progress:0,scene_id:body.sceneId,scene_version:body.sceneVersion}
      if(rerun){
        rerunSources.push(rerun[1])
        const source=recordsFixture.find(j=>j.id===rerun[1])
        result.record_id=source.record_id??source.id
        result.run_number=Math.max(1,...recordsFixture.filter(j=>j.record_id===result.record_id).map(j=>j.run_number))+1
      }
      recordsFixture.unshift(result);return respond(result)
    }
    const versionDeletion=url.pathname.match(/\/jobs\/([^/]+)\/version$/)
    if(versionDeletion&&request?.method==='DELETE'){
      deletedVersions.push(versionDeletion[1])
      const index=recordsFixture.findIndex(job=>job.id===versionDeletion[1])
      if(index>=0)recordsFixture.splice(index,1)
      return respond(null)
    }
    const deletion=url.pathname.match(/\/jobs\/([^/]+)\/record$/)
    if(deletion&&request?.method==='DELETE'){
      deletedRecords.push(deletion[1])
      for(let i=recordsFixture.length-1;i>=0;i--)if((recordsFixture[i].record_id??recordsFixture[i].id)===deletion[1])recordsFixture.splice(i,1)
      return respond(null)
    }
    if(url.pathname.endsWith('/jobs'))return respond({rows:recordsFixture,total:recordsFixture.length})
    if(/\/jobs\/rerun-\d+\/result$/.test(url.pathname))return respond(recordsFixture.find(job=>url.pathname.includes(`/${job.id}/`)))
    if(url.pathname.endsWith('/jobs/job-one/result'))return respond(record)
    if(url.pathname.endsWith('/jobs/radio-one/result'))return respond(radio)
    if(url.pathname.endsWith('/jobs/planning-radio/result')){planningRadioReads++;return respond(planningRadio)}
    if(url.pathname.endsWith('/jobs/radio-one/input'))return respond({options:{heightsM:[120],gridResolutionM:25,includeSectorPower:true}})
    if(url.pathname.endsWith('/jobs/fleet-one/result'))return respond(fleet)
    if(url.pathname.endsWith('/jobs/fleet-one/input'))return respond({options:fleetOptions})
    if(url.pathname.endsWith('/jobs/job-one/input'))return respond({options:{}})
    return Response.json({code:404,msg:'unexpected fixture request'},{status:404})
  }
  const waitFor=async find=>{
    for(let i=0;i<100;i++){
      await nextTick()
      const value=find()
      if(value)return value
      await new Promise(resolve=>setTimeout(resolve,10))
    }
    assert.fail('Workbench fixture did not reach the expected state')
  }
  const app5=createApp(LivePage)
  const queryClient=new QueryClient({defaultOptions:{queries:{gcTime:0},mutations:{gcTime:0}}})
  app5.use(VueQueryPlugin,{queryClient})
  app5.provide(ssrContextKey,{modules:new Set()})
  try {
    app5.mount(host)
    const loginTheme=host.querySelector('.login-portal .theme-toggle')
    const theme=()=>host.querySelector('.live-theme').dataset.theme
    assert.equal(theme(),'dark')
    loginTheme.click();await nextTick();assert.equal(theme(),'light')
    loginTheme.click();await nextTick();assert.equal(theme(),'dark')
    const hero=host.querySelector('.login-hero-img')
    assert.equal(hero.alt,'');assert.equal(hero.getAttribute('aria-hidden'),'true')
    const captchaRow=await waitFor(()=>host.querySelector('.login-captcha-row'))
    const refreshCaptcha=captchaRow.querySelector('button[aria-label="刷新验证码"]')
    assert.equal(refreshCaptcha.title,'点击刷新验证码')
    assert.ok(refreshCaptcha.querySelector('img[alt="登录验证码"]'))
    refreshCaptcha.click()
    await waitFor(()=>captchaReads===2&&!refreshCaptcha.disabled)
    const captchaInput=captchaRow.querySelector('input')
    captchaInput.value='11';captchaInput.dispatchEvent(new Event('input',{bubbles:true}))
    const submit=await waitFor(()=>host.querySelector('.live-form .primary:not([disabled])'))
    submit.form.dispatchEvent(new Event('submit',{cancelable:true}))
    const recordButton=await waitFor(()=>host.querySelector('.task-select'))
    assert.equal(loginRequest.code,'11');assert.equal(loginRequest.uuid,'captcha-2')
    const newCalculation=()=>host.querySelector('.top-work-actions > .primary:not([disabled])')
    const dialog=()=>host.querySelector('.new-calculation-dialog[open]')
    const chooseNewKind=value=>{
      const select=dialog().querySelector('[aria-label=新建计算任务类型]')
      select.value=value
      select.dispatchEvent(new Event('change'))
    }
    await waitFor(newCalculation)
    const rightTab=(name)=>Array.from(host.querySelectorAll('.workbench-tabs button')).find(button=>button.textContent===name)
    assert.deepEqual(Array.from(host.querySelectorAll('.workbench-tabs button'),b=>b.textContent),['场景数据','任务配置','结果摘要'])
    rightTab('场景数据').click();await nextTick()
    assert.equal(rightTab('场景数据').getAttribute('aria-pressed'),'true')
    assert.match(host.querySelector('.top-context').textContent,/研究项目.*五山校区/)
    assert.ok(host.querySelector('.flight-actions .theme-toggle'))
    const steps=()=>[...host.querySelectorAll('.topbar-steps button')]
    assert.deepEqual(steps().map(button=>button.textContent),['区域建模','基站配置','无线覆盖','航迹规划'])
    await waitFor(()=>steps()[1].dataset.complete==='true')
    assert.deepEqual(steps().map(button=>button.dataset.complete),['false','true','true','false'])
    const toggleContext=host.querySelector('.panel-toggle[aria-controls=workbench-context]')
    toggleContext.click();await nextTick()
    assert.equal(host.querySelector('.workspace').dataset.contextExpanded,'false')
    steps()[0].click();await nextTick()
    assert.equal(host.querySelector('.workspace').dataset.contextExpanded,'true')
    assert.equal(rightTab('场景数据').getAttribute('aria-pressed'),'true')
    assert.equal(writes.length,0)
    assert.ok(host.querySelector('.top-work-actions .export-trigger'))
    assert.ok(host.querySelector('.project-delete'))
    assert.ok(host.querySelector('.record-delete'))
    const applyGrants=async grants=>{
      operationGrants=grants
      await queryClient.refetchQueries({queryKey:['live-operation-permissions']})
      assert.deepEqual(queryClient.getQueryData(['live-operation-permissions']),grants)
    }
    await applyGrants([])
    await waitFor(()=>!newCalculation())
    assert.ok(!host.querySelector('.export-trigger'),'hide export without grant')
    assert.ok(!host.querySelector('.project-delete'),'hide project deletion without grant')
    assert.ok(!host.querySelector('.record-delete'),'hide record deletion without grant')
    assert.ok(!rightTab('任务配置'),'hide task configuration without grant')
    assert.ok(host.querySelector('.task-select'))
    await applyGrants(['airtwin:job:export'])
    await waitFor(()=>host.querySelector('.export-trigger'))
    assert.ok(!newCalculation(),'export-only role cannot submit')
    assert.ok(!host.querySelector('.project-delete'),'export-only role cannot delete projects')
    assert.ok(!host.querySelector('.record-delete'),'export-only role cannot delete records')
    await applyGrants(['*:*:*'])
    await waitFor(newCalculation)
    assert.equal(host.querySelector('.workflow'),null)
    await waitFor(()=>host.querySelector('.job-record-params'))
    const typeFilter=host.querySelector('[aria-label=按任务类型筛选]')
    typeFilter.value='RADIO_MAP'
    typeFilter.dispatchEvent(new Event('change'))
    await nextTick()
    assert.equal(host.querySelectorAll('.job-record').length,1)
    assert.match(host.querySelector('.job-record').textContent,/已完成.*2026-11-12 09:15.*120 m.*网格 25 m/)
    const recordTime=host.querySelector('.job-record-time time')
    assert.equal(recordTime.parentElement.textContent,'2026-11-12 09:15')
    assert.equal(recordTime.getAttribute('datetime'),'2026-11-12T01:15:00Z')
    assert.equal(recordTime.title,'提交时间：2026-11-12 09:15:00（北京时间）')
    typeFilter.value=''
    typeFilter.dispatchEvent(new Event('change'))
    await nextTick()
    host.querySelector('.import-trigger').click()
    await waitFor(dialog)
    chooseNewKind('VALIDATE_SCENE')
    await waitFor(()=>dialog()?.querySelector('form.task-setup'))
    const parameterEditor=dialog().querySelector('form.task-setup')
    const pinnedBeforeImport=host.querySelector('.record-region')?.textContent
    dialog().querySelector('.new-calculation-import').click()
    await waitFor(()=>host.querySelector('.region-import-wizard'))
    ;[...host.querySelectorAll('.region-import-wizard button')].find(button=>button.textContent==='取消').click()
    await waitFor(dialog)
    assert.equal(dialog().querySelector('[aria-label=新建计算任务类型]').value,'VALIDATE_SCENE','Cancelling import preserves the calculation draft')
    assert.equal(host.querySelector('.record-region')?.textContent,pinnedBeforeImport,'Cancelling import restores the source record')
    assert.equal(dialog().querySelector('form.task-setup'),parameterEditor,'Cancelling import preserves the existing parameter editor')
    dialog().querySelector('.new-calculation-import').click()
    await nextTick()
    const wizard=host.querySelector('.region-import-wizard')
    assert.equal(wizard.querySelector('[aria-current=step]'),null)
    assert.doesNotMatch(wizard.textContent,/预览仿真区域|确认并保存|点击替换/)
    const inputMap=wizard.querySelector('input[accept=".zip"]')
    Object.defineProperty(inputMap,'files',{value:[new File(['test'],'guangzhou.zip')]})
    inputMap.dispatchEvent(new Event('change'))
    await waitFor(()=>host.querySelector('.city-map-preview .building-scene'))
    assert.equal(cityReads,1)
    assert.equal(sceneWrites,0)
    const region=await waitFor(()=>[...wizard.querySelectorAll('select')].find(select=>[...select.options].some(option=>option.value==='wushan')))
    assert.equal(region.value,'_whole')
    assert.equal(wizard.querySelector('.btn.primary').disabled,false,'whole map can be saved without stations')
    assert.ok([...wizard.querySelectorAll('.field-section-title')].some(node=>node.textContent==='基站数据'))
    assert.doesNotMatch(wizard.textContent,/基站数据（可选）/)
    assert.doesNotMatch(host.querySelector('.city-map-preview').textContent,/尚未关联建筑文件/)
    region.value='wushan'
    region.dispatchEvent(new Event('change'))
    await nextTick()
    assert.equal(wizard.querySelector('.btn.primary').disabled,false,'a preset can also be saved without stations')
    assert.equal(wizard.querySelector('input[type=checkbox]'),null,'Calculation import cannot overwrite another region')
    assert.equal(sceneWrites,0)
    assert.equal(wizard.querySelector('.btn.primary').textContent,'保存区域并继续配置')
    wizard.querySelector('.btn.primary').click()
    await waitFor(()=>!host.querySelector('.region-import-wizard'))
    assert.equal(sceneWrites,1)
    assert.equal(importedScene.document.buildingAssetId,'city-map')
    assert.equal(importedScene.document.cityMapRegion,'wushan')
    assert.equal(importedScene.document.baseStations.length,0,'New calculation import never inherits unrelated stations')
    newCalculation().click()
    const taskDialog=await waitFor(dialog)
    assert.equal(host.querySelector('.workspace').dataset.mode,'result','Import returns to the source calculation without changing it')
    const target=taskDialog.querySelector('[aria-label=本次计算仿真区域]')
    assert.equal(target.value,'scene-new','Imported region is selected in the same calculation draft')
    target.value='s';target.dispatchEvent(new Event('change'))
    await waitFor(()=>taskDialog.querySelector('.new-calculation-region')?.textContent.includes('五山校区'))
    assert.deepEqual([...taskDialog.querySelector('[aria-label=新建计算任务类型]').options].filter(o=>o.value).map(o=>o.textContent),['无线覆盖分析','多机航迹规划','区域数据校验'])
    chooseNewKind('FLEET_PLAN')
    await waitFor(()=>taskDialog.querySelector('.task-setup'))
    assert.match(taskDialog.textContent,/导入巡检点/)
    chooseNewKind('RADIO_MAP')
    await waitFor(()=>taskDialog.querySelector('.quick-radio'))
    assert.equal(dialog(),taskDialog)
    assert.equal(host.querySelector('.workbench-task-setup'),null)
    taskDialog.querySelector('[data-cancel]').click()
    await waitFor(()=>!dialog())
    assert.equal(writes.length,0)
    assert.ok(host.querySelector('.record-region'),'Existing calculation keeps its own pinned region')
    assert.equal(host.querySelector('.import-trigger + form'),null)
    const records=host.querySelector('.records-toggle')
    records.click()
    await nextTick()
    assert.equal(host.querySelector('#calculation-records').hidden,true)
    records.click()
    await nextTick()
    assert.equal(host.querySelector('#calculation-records').hidden,false)
    host.querySelector('.task-select').click()
    await waitFor(()=>host.querySelector('.top-work-actions .export-trigger:not([disabled])'))
    assert.equal(host.querySelector('.workbench-task-setup'),null)
    assert.match(host.querySelector('.workbench-summary').textContent,/区域校验.*已完成/)
    assert.equal(host.querySelector('input[aria-label=回放时刻]'),null)
    host.querySelector('.theme-toggle').click()
    await nextTick()
    assert.equal(host.querySelector('.live-theme').dataset.theme,'light')
    host.querySelector('.theme-toggle').click()
    await nextTick()
    assert.equal(host.querySelector('.live-theme').dataset.theme,'dark')
    assert.ok(host.querySelector('.workbench-summary'))
    host.querySelectorAll('.task-select')[1].click()
    await waitFor(()=>host.querySelector('#result-layer-controls .radio-result-context'))
    assert.equal(host.querySelector('.workspace').dataset.mode,'result')
    assert.match(host.querySelector('.result-parameter-strip').textContent,/120 m.*25 m.*数据 v1/)
    assert.match(host.querySelector('#result-layer-controls').textContent,/33\.3%/)
    const resultControls=host.querySelector('#result-layer-controls')
    const metricSelect=resultControls.querySelector('select:not([aria-label])')
    metricSelect.value='sinrDb'
    metricSelect.dispatchEvent(new Event('change'))
    const resultView=resultControls.querySelector('[aria-label=无线覆盖视图]')
    assert.deepEqual(Array.from(resultView.options,option=>option.value),['overlay','flat','surface'])
    assert.equal(resultView.value,'overlay')
    assert.equal(resultView.querySelector('[value=overlay]').disabled,false)
    await nextTick()
    assert.ok(host.querySelector('.radio-building-view'))
    assert.match(resultControls.textContent,/叠加形态.*三维曲面.*水平切片/)
    assert.match(host.querySelector('.result-parameter-strip').textContent,/120 m.*25 m.*SINR.*数据 v1/)
    queryClient.setQueryData(['live-scene','p','s',1],{version:1,document:{
      name:'五山校区',buildingAssetId:'test-building',baseStations:[{id:'BS1',name:'基站 1',xM:25,yM:25,heightM:15,sectors:[{}]}],
      bounds:{widthM:75,lengthM:75,maxAltitudeM:200,originLongitude:0,originLatitude:0},
    }})
    await waitFor(()=>host.querySelector('.radio-building-view .building-scene'))
    const overlay=host.querySelector('.radio-building-view .building-scene')
    rightTab('场景数据').click()
    await nextTick()
    assert.equal(rightTab('场景数据').getAttribute('aria-pressed'),'true')
    assert.equal(host.querySelector('.workbench-summary').hidden,true)
    assert.match(host.querySelector('.workbench-scene-data').textContent,/显示版本 v1/)
    assert.doesNotMatch(host.querySelector('.workbench-scene-data').textContent,/导入 \/ 替换数据/)
    assert.equal(host.querySelector('.radio-building-view .building-scene'),overlay)
    rightTab('结果摘要').click()
    await nextTick()
    assert.equal(host.querySelector('.workbench-summary').hidden,false)
    assert.equal(host.querySelector('.workbench-scene-data'),null)
    assert.equal(resultView.value,'overlay')
    resultView.value='flat'
    resultView.dispatchEvent(new Event('change'))
    await nextTick()
    assert.equal(host.querySelector('.radio-building-view'),null)
    const flatCanvas=host.querySelector('.map-panel canvas')
    assert.ok(flatCanvas)
    assert.equal(metricSelect.value,'sinrDb')
    assert.equal(host.querySelector('.inspector .workbench-task-setup'),null)
    assert.doesNotMatch(host.querySelector('.inspector').textContent,/导入 \/ 替换数据/)
    rightTab('任务配置').click()
    const savedRadio=await waitFor(()=>host.querySelector('.saved-task-setup'))
    assert.equal(host.querySelector('.workspace').dataset.mode,'result')
    assert.equal(host.querySelector('.map-panel canvas'),flatCanvas)
    assert.equal(host.querySelector('#result-layer-controls'),resultControls)
    assert.equal(host.querySelector('.workbench-summary').hidden,true)
    assert.ok(newCalculation())
    assert.ok(!host.querySelector('.top-work-actions .export-trigger').disabled)
    assert.equal(host.querySelector('.workbench-task-setup .setup-kind').textContent,'无线覆盖分析')
    assert.equal(savedRadio.querySelector('select'),null)
    assert.deepEqual([...savedRadio.querySelectorAll('input')].map(el=>el.type==='checkbox'?el.checked:el.value),['120','25',true])
    assert.equal(host.querySelector('.task-select[aria-pressed=true]').closest('.job-record').querySelector('.job-record-heading b').textContent,'无线覆盖')
    rightTab('结果摘要').click()
    await waitFor(()=>host.querySelector('#result-layer-controls .radio-result-context'))
    assert.match(host.querySelector('.result-parameter-strip').textContent,/120 m.*25 m/)
    assert.equal(host.querySelector('[aria-label=无线覆盖视图]').value,'flat')
    assert.equal(metricSelect.value,'sinrDb')
    assert.equal(host.querySelector('.workbench-task-setup'),null)
    rightTab('任务配置').click()
    const radioRerun=await waitFor(()=>host.querySelector('.saved-task-setup'))
    assert.doesNotMatch(radioRerun.textContent,/重新计算会生成/)
    const radioButton=radioRerun.querySelector('button.primary')
    assert.equal(radioButton.textContent,'计算')
    assert.ok(radioButton.disabled)
    radioRerun.dispatchEvent(new Event('submit',{cancelable:true}))
    const height=radioRerun.querySelector('input')
    height.value=' 120.00 ';height.dispatchEvent(new Event('input'))
    await nextTick()
    assert.ok(radioButton.disabled)
    assert.equal(writes.length,0)
    height.value='60, 120';height.dispatchEvent(new Event('input'))
    await nextTick()
    assert.equal(radioButton.disabled,false)
    height.value='120';height.dispatchEvent(new Event('input'))
    await nextTick()
    assert.ok(radioButton.disabled)
    height.value='60, 120';height.dispatchEvent(new Event('input'))
    radioRerun.dispatchEvent(new Event('submit',{cancelable:true}))
    await waitFor(()=>host.querySelector('[aria-label="复制任务编号 rerun-1"]'))
    assert.equal(writes[0].kind,'RADIO_MAP')
    assert.equal(writes[0].sceneVersion,1)
    assert.deepEqual(writes[0].options,{heightsM:[60,120],gridResolutionM:25,includeSectorPower:true})
    assert.equal(host.querySelectorAll('.job-record').length,3)
    assert.equal(host.querySelector('[aria-label="复制任务编号 radio-one"]'),null)
    assert.equal(rerunSources[0],'radio-one')
    const radioVersions=await waitFor(()=>host.querySelector('[aria-label=计算版本]'))
    assert.deepEqual([...radioVersions.options].map(o=>o.value),['rerun-1','radio-one'])
    assert.equal(radioVersions.options[1].textContent,'2026-11-12 09:15:00 · 已完成')
    assert.ok(host.querySelector('[aria-label=删除此版本]').disabled)
    assert.doesNotMatch(radioVersions.textContent,/最新/)
    radioVersions.value='radio-one';radioVersions.dispatchEvent(new Event('change'))
    await waitFor(()=>host.querySelector('#result-layer-controls .radio-result-context'))
    assert.equal(host.querySelector('[aria-label=计算版本]').value,'radio-one')
    assert.ok(host.querySelector('[aria-label="复制任务编号 rerun-1"]').closest('.job-record').classList.contains('on'))
    assert.equal(host.querySelectorAll('.job-record')[1].querySelector('.job-record-heading b').textContent,'无线覆盖')
    rightTab('任务配置').click()
    const priorRadio=await waitFor(()=>host.querySelector('.saved-task-setup'))
    assert.ok(priorRadio.querySelector('button.primary').disabled,'cannot rerun an older version while the latest run is active')

    const sceneDoc={name:'五山校区',baseStations:[{id:'BS1',name:'基站 1',xM:25,yM:25,heightM:15,sectors:[{}]}],
      bounds:{widthM:75,lengthM:75,maxAltitudeM:200,originLongitude:0,originLatitude:0}}
    queryClient.setQueryData(['live-scene','p','s',1],{version:1,document:sceneDoc})
    const fleetRecord=Array.from(host.querySelectorAll('.job-record')).find(card=>card.querySelector('.job-record-heading b')?.textContent==='航线规划')
    fleetRecord.querySelector('.task-select').click()
    const sceneDuringRun=await waitFor(()=>host.querySelector('.map-panel>.building-scene'))
    const progress=await waitFor(()=>host.querySelector('#workbench-context progress[aria-label=计算进度]'))
    assert.equal(progress.value,0)
    assert.equal(host.querySelector('.map-panel .map-placeholder'),null)
    const key=['live-job','p',fleet.id]
    await waitFor(()=>queryClient.getQueryData(key)?.state==='QUEUED')
    queryClient.setQueryData(key,{...fleet,state:'RUNNING',stage:'PREPARING_RADIO',stageProgress:15})
    await waitFor(()=>progress.value===15)
    assert.equal(host.querySelector('.map-panel>.building-scene'),sceneDuringRun)
    assert.doesNotMatch(host.querySelector('.map-panel').textContent,/准备无线覆盖|计算进度/)
    queryClient.setQueryData(key,{...fleet,state:'RUNNING',progress:24})
    await waitFor(()=>progress.value===24)
    assert.equal(host.querySelector('.map-panel>.building-scene'),sceneDuringRun)
    assert.equal(fleetRecord.querySelectorAll('.job-record-actions button').length,2)
    assert.ok(fleetRecord.querySelector('.job-record-actions [aria-label=取消任务]'))
    queryClient.setQueryData(key,{...fleet,state:'SUCCEEDED',progress:100,result:{radioJobId:planningRadio.id,radioSceneSha256:'planning-snapshot',
      paths:[{uavId:'UAV1',points:[[0,0,20],[25,25,20]],timesSeconds:[0,10]}]}})
    await waitFor(()=>fleetRecord.querySelector('.job-record-state')?.dataset.state==='SUCCEEDED')
    assert.equal(steps()[3].dataset.complete,'true')
    assert.equal(host.querySelector('.map-panel>.building-scene'),sceneDuringRun)
    assert.equal(host.querySelector('#workbench-context progress'),null)
    assert.equal(fleetRecord.querySelector('.job-record-state').textContent,'已完成')
    assert.ok(fleetRecord.querySelector('.job-record-actions [aria-label^=复制任务编号]'))
    assert.ok(fleetRecord.querySelector('.job-record-actions [aria-label=删除记录]'))
    assert.equal(fleetRecord.querySelector('.task-select .job-record-actions'),null)
    const resultTabs=[...host.querySelectorAll('.fleet-result-tabs button')]
    const activeResultTab=()=>resultTabs.filter(button=>button.getAttribute('aria-pressed')==='true').map(button=>button.textContent)
    assert.deepEqual(activeResultTab(),['机队监控'])
    assert.match(host.querySelector('#workbench-context').textContent,/机队状态/)
    const monitor=host.querySelector('.fleet-monitor')
    assert.doesNotMatch(monitor.textContent,/显示全部|无线图估算/)
    const heatToggle=()=>[...host.querySelectorAll('.view-switch button')].find(button=>button.textContent==='热力图')
    assert.equal(heatToggle().getAttribute('aria-pressed'),'false')
    assert.equal(host.querySelector('#fleet-radio-layer'),null)
    const lastWrites=writes.length
    heatToggle().click()
    const layerControls=await waitFor(()=>host.querySelector('#fleet-radio-layer select')?.closest('section'))
    assert.match(layerControls.textContent,/规划热力图/)
    assert.ok(layerControls.closest('.building-map-stage .campus-map-tools'))
    const [layerHeight,layerMetric,shape]=layerControls.querySelectorAll('select')
    assert.deepEqual([...shape.options].map(o=>o.value),['surface','slice'])
    assert.equal(shape.value,'surface')
    assert.deepEqual([...layerHeight.options].map(o=>o.value),['20','40'])
    assert.equal(layerHeight.value,'20')
    assert.equal(layerMetric.value,'sinrDb')
    assert.deepEqual([...layerMetric.options].map(o=>o.value),['sinrDb','rssDbm'])
    layerHeight.value='40';layerHeight.dispatchEvent(new Event('change'))
    layerMetric.value='rssDbm';layerMetric.dispatchEvent(new Event('change'))
    shape.value='slice';shape.dispatchEvent(new Event('change'))
    await nextTick()
    assert.match(layerControls.querySelector('.radio-overlay-legend').textContent,/dBm/)
    assert.equal(planningRadioReads,1,'heatmap and monitor share the planning radio request')
    assert.equal(writes.length,lastWrites,'viewing a layer does not submit a calculation')
    assert.equal(host.querySelector('.map-panel>.building-scene'),sceneDuringRun)
    const layerSourceKey=['fleet-monitor-radio','p',planningRadio.id]
    queryClient.setQueryData(layerSourceKey,{...planningRadio,scene_version:2})
    await waitFor(()=>layerControls.textContent.includes('没有与区域版本匹配'))
    queryClient.setQueryData(layerSourceKey,{...planningRadio,result:{...planningRadio.result,sceneSha256:'different'}})
    await nextTick()
    assert.match(layerControls.textContent,/没有与区域版本匹配/)
    queryClient.setQueryData(layerSourceKey,planningRadio)
    await waitFor(()=>layerControls.querySelector('select'))
    assert.deepEqual([...layerControls.querySelectorAll('select')].map(el=>el.value),['40','rssDbm','slice'])
    heatToggle().click()
    await nextTick()
    assert.equal(host.querySelector('#fleet-radio-layer'),null)
    const uavRow=monitor.querySelector('.fleet-unit')
    assert.equal(uavRow.getAttribute('aria-pressed'),'false')
    uavRow.click()
    await nextTick()
    assert.equal(uavRow.getAttribute('aria-pressed'),'true')
    uavRow.click()
    await nextTick()
    assert.equal(uavRow.getAttribute('aria-pressed'),'false')
    for(const [index,content] of [[1,'此结果未提供任务分配'],[2,'此结果未提供风险记录'],[3,'任务记录与审计']]){
      resultTabs[index].click()
      await nextTick()
      assert.deepEqual(activeResultTab(),[resultTabs[index].textContent])
      assert.ok(host.querySelector('#workbench-context').textContent.includes(content))
      assert.doesNotMatch(host.querySelector('#workbench-context').textContent,/机队状态/)
    }
    resultTabs[0].click()
    await nextTick()
    assert.deepEqual(activeResultTab(),['机队监控'])
    rightTab('任务配置').click()
    await waitFor(()=>host.querySelector('.saved-task-setup'))
    assert.equal(host.querySelector('.map-panel>.building-scene'),sceneDuringRun)
    assert.ok(newCalculation())
    ;[...host.querySelectorAll('.view-switch button')].find(button=>button.textContent==='二维轨迹').click()
    const replay=await waitFor(()=>host.querySelector('.map-panel .trajectory-replay'))
    const timeline=replay.querySelector('input[aria-label=回放时刻]')
    timeline.value='4.2'
    timeline.dispatchEvent(new Event('input'))
    rightTab('结果摘要').click()
    await nextTick()
    rightTab('任务配置').click()
    const editor=await waitFor(()=>host.querySelector('.saved-task-setup'))
    assert.equal(host.querySelector('.map-panel .trajectory-replay'),replay)
    assert.equal(timeline.value,'4.2')
    newCalculation().click()
    await waitFor(dialog)
    chooseNewKind('RADIO_MAP')
    await waitFor(()=>dialog()?.querySelector('.quick-radio'))
    assert.equal(host.querySelector('.saved-task-setup'),editor)
    assert.equal(host.querySelector('.map-panel .trajectory-replay'),replay)
    dialog().querySelector('[data-cancel]').click()
    await waitFor(()=>!dialog())
    assert.equal(host.querySelector('.workspace').dataset.mode,'result')
    assert.equal(host.querySelector('.saved-task-setup'),editor)
    assert.equal(timeline.value,'4.2')
    // The current region may already be on a newer revision. Editing is pinned to the original one.
    queryClient.setQueryData(['live-scenes','p'],{rows:[{id:'s',name:'五山校区',current_version:2}],total:1})
    rightTab('任务配置').click()
    const savedFleet=await waitFor(()=>host.querySelector('.saved-task-setup'))
    assert.match(host.querySelector('.setup-heading').textContent,/区域 v1/)
    assert.equal(host.querySelector('.setup-kind').textContent,'多机航迹规划')
    assert.match(savedFleet.textContent,/2 架 · 1 个巡检点/)
    assert.match(savedFleet.textContent,/禁飞区\s*1 个/)
    assert.equal(savedFleet.querySelector('input').value,'60, 100')
    const fleetButton=savedFleet.querySelector('button.primary')
    assert.ok(fleetButton.disabled)
    const altitude=savedFleet.querySelector('input')
    altitude.value='100，60.0';altitude.dispatchEvent(new Event('input'))
    await nextTick()
    assert.ok(fleetButton.disabled)
    altitude.value='60, 100';altitude.dispatchEvent(new Event('input'))
    const radius=[...savedFleet.querySelectorAll('label')].find(l=>l.textContent==='半径 / 米').querySelector('input')
    radius.value='6';radius.dispatchEvent(new Event('input'))
    await nextTick()
    assert.equal(fleetButton.disabled,false)
    radius.value='5';radius.dispatchEvent(new Event('input'))
    await nextTick()
    assert.ok(fleetButton.disabled)
    const speed=[...savedFleet.querySelectorAll('label')].find(l=>l.textContent==='速度 / m/s').querySelector('input')
    speed.value='12';speed.dispatchEvent(new Event('input'))
    await nextTick()
    assert.equal(fleetButton.disabled,false)
    savedFleet.dispatchEvent(new Event('submit',{cancelable:true}))
    await waitFor(()=>host.querySelector('[aria-label="复制任务编号 rerun-2"]'))
    assert.equal(writes.length,2)
    assert.equal(writes[1].kind,'FLEET_PLAN')
    assert.equal(writes[1].sceneVersion,1)
    assert.deepEqual(writes[1].options,{...fleetOptions,speedMps:12})
    assert.equal(host.querySelectorAll('.job-record').length,3)
    assert.equal(host.querySelector('[aria-label="复制任务编号 fleet-one"]'),null)
    assert.equal(rerunSources[1],'fleet-one')
    assert.equal(host.querySelector('[aria-label="复制任务编号 rerun-2"]').closest('.job-record').querySelector('.task-select').getAttribute('aria-pressed'),'true')
    newCalculation().click()
    await waitFor(dialog)
    chooseNewKind('VALIDATE_SCENE')
    const validation=await waitFor(()=>dialog()?.querySelector('form.task-setup'))
    assert.match(dialog().querySelector('.new-calculation-region').textContent,/五山校区 · v2/)
    assert.equal(host.querySelector('.workbench-task-setup'),null)
    validation.dispatchEvent(new Event('submit',{cancelable:true}))
    await waitFor(()=>host.querySelector('[aria-label="复制任务编号 rerun-3"]'))
    assert.equal(writes[2].kind,'VALIDATE_SCENE')
    assert.equal(writes[2].sceneVersion,2)
    assert.equal(dialog(),null)
    assert.equal(host.querySelectorAll('.job-record').length,4)
    const latestRadio=recordsFixture.find(j=>j.id==='rerun-1')
    latestRadio.state='FAILED'
    recordsFixture.unshift({...latestRadio,id:'radio-later',run_number:3,created_at:'2026-11-12T01:16:00Z'})
    await queryClient.invalidateQueries({queryKey:['live-jobs','p']})
    const radioCard=await waitFor(()=>host.querySelector('[aria-label="复制任务编号 radio-later"]')?.closest('.job-record'))
    radioCard.querySelector('.task-select').click()
    const versions=await waitFor(()=>host.querySelector('[aria-label=计算版本]'))
    assert.deepEqual([...versions.options].map(o=>o.value),['radio-later','rerun-1','radio-one'])
    versions.value='radio-one'
    versions.dispatchEvent(new Event('change'))
    const versionButton=await waitFor(()=>host.querySelector('[aria-label=删除此版本]'))
    versionButton.click()
    const versionConfirmation=await waitFor(()=>host.querySelector('[role=alertdialog]'))
    assert.match(versionConfirmation.textContent,/其他版本会保留/)
    versionConfirmation.querySelector('.primary').click()
    await waitFor(()=>host.querySelector('[aria-label=计算版本]')?.options.length===2)
    assert.deepEqual(deletedVersions,['radio-one'])
    assert.equal(host.querySelector('[aria-label=计算版本]').value,'radio-later')
    assert.equal(host.querySelectorAll('.job-record').length,4)
    const groupedRadio=radioCard.querySelector('[aria-label=删除记录]')
    groupedRadio.click()
    const confirmation=await waitFor(()=>host.querySelector('[role=alertdialog]'))
    assert.match(confirmation.textContent,/所有计算版本/)
    confirmation.querySelector('.primary').click()
    await waitFor(()=>!host.querySelector('[aria-label="复制任务编号 radio-later"]'))
    assert.deepEqual(deletedRecords,['radio-one'])
    assert.equal(host.querySelectorAll('.job-record').length,3)

    const originalScene={name:'五山校区',description:'保留导入配置',buildingAssetId:null,
      geometrySettings:{inputCoordinates:'WGS84',heightField:'Height'},
      bounds:{widthM:75,lengthM:75,maxAltitudeM:200,originLongitude:113,originLatitude:23},
      baseStations:[{id:'BS1',name:'基站 1',xM:25,yM:25,heightM:15,
        sectors:[{id:'S1',pattern:'SECTOR',azimuthDeg:120,mechanicalTiltDeg:3,electricalTiltDeg:6,frequencyMhz:3500,
          txPowerDbm:43,antennaGainDbi:17,bandwidthMhz:100,txPorts:8}]}]}
    stationVersion=2
    stationRevisions.set(1,originalScene);stationRevisions.set(2,originalScene)
    const action=(label)=>[...host.querySelectorAll('.region-summary button')].find(el=>el.textContent.trim()===label)
    host.querySelector('[aria-label="复制任务编号 job-one"]').closest('.job-record').querySelector('.task-select').click()
    rightTab('场景数据').click()
    await queryClient.invalidateQueries({queryKey:['live-scene','p','s']})
    const openCurrent=await waitFor(()=>action('打开当前版本'))
    assert.equal(action('编辑基站'),undefined)
    openCurrent.click()
    const begin=await waitFor(()=>action('编辑基站'))
    const values=selector=>[...host.querySelectorAll(`${selector} .station-param`)].map(field=>[
      field.querySelector('dt').textContent,
      field.querySelector('dd').textContent,
    ])
    assert.deepEqual(values('.station-position'),[['X（向东）','25m'],['Y（向北）','25m'],['高度（Z）','15m']])
    assert.deepEqual(values('.sector-summary'),[['方位角','120°'],['机械下倾角','3°'],['电子下倾角','6°'],['载波频率','3500MHz'],['发射功率','43dBm']])
    begin.click();await nextTick()
    assert.ok(action('保存基站参数').disabled)
    const edit=(label,value)=>{
      const input=[...host.querySelectorAll('.station-config label')].find(el=>el.textContent===label).querySelector('input')
      input.value=value;input.dispatchEvent(new Event('input'))
    }
    const submitStation=()=>host.querySelector('.station-config').dispatchEvent(new Event('submit',{cancelable:true}))
    edit('高度（Z） m','')
    await nextTick();submitStation()
    await waitFor(()=>host.querySelector('.station-config [role=alert]'))
    assert.equal(stationWrites.length,0)
    edit('高度（Z） m','15')
    edit('X（向东） m','0')
    await nextTick()
    assert.equal(action('保存基站参数').disabled,false,'changing only X enables saving, including zero')
    edit('Y（向北） m','75.1')
    await nextTick();submitStation()
    await waitFor(()=>host.querySelector('.station-config [role=alert]')?.textContent.includes('Y 坐标'))
    assert.equal(stationWrites.length,0)
    edit('Y（向北） m','37.625')
    edit('高度（Z） m','29.5')
    edit('方位角 °','0')
    edit('机械下倾角 °','0')
    edit('电子下倾角 °','9')
    await nextTick();submitStation()
    await waitFor(()=>host.textContent.includes('基站参数已保存 · v3'))
    assert.deepEqual(stationWrites,[{expectedVersion:2,document:{...originalScene,
      baseStations:[{...originalScene.baseStations[0],xM:0,yM:37.625,heightM:29.5,sectors:[{
        ...originalScene.baseStations[0].sectors[0],azimuthDeg:0,mechanicalTiltDeg:0,electricalTiltDeg:9}]}]}}])
    assert.deepEqual(values('.station-position'),[['X（向东）','0m'],['Y（向北）','37.625m'],['高度（Z）','29.5m']])
    assert.equal(stationRevisions.get(2).baseStations[0].xM,25)
    assert.equal(stationRevisions.get(2).baseStations[0].yM,25)
    assert.equal(stationRevisions.get(2).baseStations[0].heightM,15)
    newCalculation().click()
    await waitFor(()=>dialog()?.querySelector('.new-calculation-region')?.textContent.includes('v3'))
    dialog().querySelector('button[aria-label=关闭新建计算]').click()
    await nextTick()
    action('编辑基站').click();await nextTick()
    edit('高度（Z） m','30');await nextTick()
    rejectStationSave=true;submitStation()
    await waitFor(()=>action('重新载入'))
    assert.match(host.querySelector('.station-config [role=alert]').textContent,/本次修改未保存/)
    assert.equal(stationRevisions.get(3).baseStations[0].heightM,29.5)
    stationRevisions.set(++stationVersion,{...originalScene,baseStations:[{...originalScene.baseStations[0],heightM:33}]})
    action('重新载入').click()
    await waitFor(()=>action('编辑基站')&&host.querySelector('.region-summary').textContent.includes('显示版本 v4'))
    assert.deepEqual(values('.station-position').at(-1),['高度（Z）','33m'])
  } finally {
    app5.unmount()
    queryClient.clear()
    globalThis.fetch=originalFetch
  }
  const {RegionSummary}=await server.ssrLoadModule('/src/components/RegionSummary.tsx')
  const mapAction=shallowRef(null), pickingStation=shallowRef(false)
  const original={id:'station-scene',version:1,current_version:1,document:{name:'地图点选测试',
    bounds:{widthM:100,lengthM:160,maxAltitudeM:120,originLongitude:113,originLatitude:23},baseStations:[]}}
  const stationSnapshot=shallowRef(original)
  let marker,stationUpdate
  const stationApp=createApp({render:()=>h(RegionSummary,{
    project:'p',snapshot:stationSnapshot.value,currentVersion:stationSnapshot.value.version,mapEditable:true,
    mapAction:mapAction.value,pickingStation:pickingStation.value,onPickStation:active=>{pickingStation.value=active},
    onDraftMarkers:value=>{marker=value},onSaved:(_project,saved)=>{stationSnapshot.value=saved},
  })})
  const stationClient=new QueryClient({defaultOptions:{queries:{gcTime:0},mutations:{gcTime:0}}})
  stationApp.use(VueQueryPlugin,{queryClient:stationClient})
  stationApp.provide(ssrContextKey,{modules:new Set()})
  globalThis.fetch=async(_path,request)=>{
    stationUpdate=JSON.parse(request.body)
    return respond({id:'station-scene',version:2,current_version:2,document:stationUpdate.document})
  }
  try{
    stationApp.mount(host)
    const stationButton=text=>[...host.querySelectorAll('button')].find(button=>button.textContent.trim()===text)
    stationButton('地图点选新增').click()
    await nextTick();assert.equal(pickingStation.value,true)
    mapAction.value={kind:'add',point:{xM:23.1252,yM:45.8752}}
    await waitFor(()=>host.querySelector('[data-station-draft=true]'))
    const stationRow=id=>host.querySelector('[data-station-id="'+id+'"]')
    const input=name=>[...stationRow('BS1').querySelectorAll('label')].find(label=>label.textContent===name).querySelector('input')
    const fill=(name,value)=>{const field=input(name);field.value=value;field.dispatchEvent(new Event('input'))}
    assert.deepEqual([input('X（向东） m').value,input('Y（向北） m').value],['23.125','45.875'])
    assert.deepEqual(marker,[{id:'BS1',xM:23.125,yM:45.875,heightM:30}])
    mapAction.value={kind:'add',point:{xM:50,yM:100}}
    await waitFor(()=>stationRow('BS2'))
    assert.equal(pickingStation.value,true)
    assert.equal(stationButton('保存基站参数').disabled,true)
    stationButton('完成点选').click()
    await nextTick()
    fill('X（向东） m','32.5')
    fill('Y（向北） m','60')
    fill('高度（Z） m','18')
    fill('方位角 °','90')
    fill('机械下倾角 °','3')
    fill('电子下倾角 °','6')
    await nextTick()
    assert.deepEqual(marker,[{id:'BS1',xM:32.5,yM:60,heightM:18},{id:'BS2',xM:50,yM:100,heightM:30}])
    stationButton('保存基站参数').click()
    await waitFor(()=>stationSnapshot.value.version===2)
    assert.equal(stationUpdate.expectedVersion,1)
    assert.equal(original.document.baseStations.length,0)
    assert.deepEqual(stationUpdate.document.baseStations.map(s=>[s.xM,s.yM,s.heightM,s.sectors[0].azimuthDeg,
      s.sectors[0].mechanicalTiltDeg,s.sectors[0].electricalTiltDeg]),[[32.5,60,18,90,3,6],[50,100,30,0,0,0]])
    mapAction.value={kind:'select',id:'BS1'}
    await waitFor(()=>host.querySelector('[data-station-id="BS1"] input[type=number]'))
    assert.equal(host.querySelector('[data-station-id="BS1"]').open,true)
    assert.equal(input('X（向东） m').value,'32.5')
  }finally{
    stationApp.unmount()
    stationClient.clear()
    globalThis.fetch=originalFetch
  }
  const {RegionImport}=await server.ssrLoadModule('/src/components/RegionImport.tsx')
  const importPoint=shallowRef(null), importPicking=shallowRef(false)
  let importMarker, importPayload, savedRegion
  const importApp=createApp({render:()=>h(RegionImport,{
    project:'point-pick',stationPoint:importPoint.value,pickingStation:importPicking.value,
    onPickStation:active=>{importPicking.value=active},onStationMap:value=>{importMarker=value?.markers},
    onSaved:id=>{savedRegion=id},onMapSelected:()=>{},onPickRange:()=>{},
  })})
  importApp.use(VueQueryPlugin,{queryClient:stationClient})
  importApp.provide(ssrContextKey,{modules:new Set()})
  globalThis.fetch=async(path,request)=>{
    const url=new URL(path,'http://localhost')
    if(url.pathname.endsWith('/assets'))return respond({rows:[{id:'guangzhou',kind:'CITY_MAP_ZIP',filename:'guangzhou.zip'}],total:1})
    if(url.pathname.endsWith('/imports/city-maps/guangzhou/regions'))return respond({name:'广州地图',regions:[],extent:{west:113,south:23,east:113.1,north:23.1}})
    if(url.pathname.endsWith('/scenes')&&request.method==='POST'){
      importPayload=JSON.parse(request.body);return respond({id:'point-picked-region'})
    }
    throw Error('Unexpected import request: '+path)
  }
  try{
    importApp.mount(host)
    const button=text=>[...host.querySelectorAll('button')].find(node=>node.textContent.trim()===text)
    await waitFor(()=>button('地图点选新增')&&!button('地图点选新增').disabled)
    assert.equal(button('保存仿真区域').disabled,false)
    button('地图点选新增').click()
    await nextTick();assert.equal(importPicking.value,true)
    importPoint.value={xM:-10,yM:50}
    await waitFor(()=>host.textContent.includes('请点击所选仿真范围内的位置'))
    assert.equal(importPicking.value,true)
    importPoint.value={xM:20.1254,yM:55.25}
    await waitFor(()=>host.querySelector('.imported-station-draft'))
    assert.equal(importPicking.value,true)
    assert.deepEqual(importMarker,[{id:'BS1',xM:20.125,yM:55.25,heightM:30}])
    importPoint.value={xM:25,yM:82}
    await waitFor(()=>importMarker.length===2)
    importPoint.value={xM:35,yM:95}
    await waitFor(()=>importMarker.length===3)
    button('完成点选').click()
    await nextTick();assert.equal(importPicking.value,false)
    const row=id=>host.querySelector('.imported-station-draft[data-station-id="'+id+'"]')
    const rowButton=(id,text)=>[...row(id).querySelectorAll('button')].find(node=>node.textContent===text)
    rowButton('BS2','移除').click()
    await waitFor(()=>!row('BS2'))
    const inputs=[...row('BS1').querySelectorAll('input')]
    assert.deepEqual(inputs.map(input=>input.value),['20.125','55.25','30','0','0','0'])
    for(const [i,value] of ['34.5','67','42','135','4','6'].entries()){
      inputs[i].value=value;inputs[i].dispatchEvent(new Event('input'))
    }
    await nextTick()
    assert.deepEqual(importMarker,[{id:'BS1',xM:34.5,yM:67,heightM:42},{id:'BS3',xM:35,yM:95,heightM:30}])
    rowButton('BS1','重新点选').click()
    await nextTick();assert.equal(importPicking.value,true)
    importPoint.value={xM:100,yM:105}
    await waitFor(()=>!importPicking.value)
    assert.deepEqual(importMarker,[{id:'BS1',xM:100,yM:105,heightM:42},{id:'BS3',xM:35,yM:95,heightM:30}])
    button('保存仿真区域').click()
    await waitFor(()=>savedRegion==='point-picked-region')
    assert.deepEqual(importPayload.baseStations.map(({id,xM,yM,heightM,sectors:[{azimuthDeg,mechanicalTiltDeg,electricalTiltDeg}]})=>
      [id,xM,yM,heightM,azimuthDeg,mechanicalTiltDeg,electricalTiltDeg]),[['BS1',100,105,42,135,4,6],['BS3',35,95,30,0,0,0]])
  }finally{
    importApp.unmount()
    stationClient.clear()
    globalThis.fetch=originalFetch
  }
  const {QuickRadio}=await server.ssrLoadModule('/src/components/QuickRadio.tsx')
  const {TaskSetup}=await server.ssrLoadModule('/src/components/TaskSetup.tsx')
  let assignmentPayload,assignmentPreview
  const assignmentApp=createApp({render:()=>h(TaskSetup,{
    project:'p',scene:'s',version:1,kind:'FLEET_PLAN',document:{bounds:{originLongitude:113,originLatitude:23,widthM:100,lengthM:100,maxAltitudeM:200}},
    onPreview:value=>{assignmentPreview=value},onSubmitted:()=>{},
  })})
  const assignmentQuery=new QueryClient({defaultOptions:{queries:{gcTime:0},mutations:{gcTime:0}}})
  assignmentApp.use(VueQueryPlugin,{queryClient:assignmentQuery})
  assignmentApp.provide(ssrContextKey,{modules:new Set()})
  globalThis.fetch=async(_path,request)=>{
    assignmentPayload=JSON.parse(request.body)
    return respond({id:'test-fleet',state:'QUEUED',kind:'FLEET_PLAN'})
  }
  try {
    assignmentApp.mount(host)
    const disclosures=[...host.querySelectorAll('.fleet-setup > details.fleet-setup-section')]
    assert.deepEqual(disclosures.slice(0,3).map(d=>d.firstElementChild.firstChild.textContent),['任务分配','机队设置','飞行参数'])
    assert.ok(disclosures.every(d=>!d.open))
    for(const section of disclosures.slice(0,3))section.firstElementChild.click()
    assert.ok(disclosures.slice(0,3).every(d=>d.open))
    assert.equal(host.querySelectorAll('.aircraft-draft').length,0)
    assert.equal(host.querySelector('.primary').disabled,true)
    const choose=(label,value)=>{const el=host.querySelector(label);el.value=value;el.dispatchEvent(new Event('change'))}
    const baseMode='.fleet-setup-grid label:nth-child(2) select'
    assert.equal(host.querySelectorAll('.fleet-setup-actions .btn').length,3)
    assert.equal(host.querySelector('.fleet-setup-actions .fleet-setup-import').textContent.trim(),'导入完整任务')
    choose('[aria-label="无人机数量"]','1')
    ;[...host.querySelectorAll('.manual-assignment button')].find(b=>b.textContent.includes('添加巡检点')).click()
    await nextTick()
    const setInput=(el,value)=>{el.value=value;el.dispatchEvent(new Event('input'))}
    const point=host.querySelectorAll('.manual-assignment fieldset input')
    ;['40','50','80','2'].forEach((v,i)=>setInput(point[i],v))
    assert.equal(host.querySelector(baseMode).value,'auto')
    assert.equal(host.querySelectorAll('.aircraft-draft').length,0)
    assert.equal(host.querySelector('[aria-label="基地 X"]'),null)
    await nextTick()
    assert.equal(assignmentPreview.unassignedWaypoints[0].id,'P1')
    assert.match(host.querySelector('.primary').textContent,/分配并规划航迹/)
    for(const section of disclosures.slice(0,3))section.firstElementChild.click()
    assert.ok(disclosures.every(d=>!d.open))
    assert.match(disclosures[0].firstElementChild.textContent,/1 个巡检点/)
    assert.match(disclosures[1].firstElementChild.textContent,/1 架/)
    assert.equal(host.querySelector('.primary').disabled,false,host.textContent)
    host.querySelector('form').dispatchEvent(new Event('submit',{cancelable:true}))
    await waitFor(()=>assignmentPayload||host.querySelector('[role="alert"]'))
    assert.ok(assignmentPayload,host.querySelector('[role="alert"]')?.textContent)
    assert.deepEqual(assignmentPayload.options.unassignedWaypoints,[{id:'P1',position:[40,50,80],dwellSeconds:2}])
    assert.deepEqual(assignmentPayload.options.altitudeLayersM,[60,80])
    assert.equal(assignmentPayload.options.autoDepotHeightM,60)
    assert.deepEqual(assignmentPayload.options.tasks,[{uavId:'UAV1',earliestDepartureSeconds:0}])
    assert.ok(!assignmentPayload.options.tasks[0].waypoints?.length)
    await waitFor(()=>!host.querySelector('.primary').disabled)
    const pointsFile=host.querySelector('[aria-label="巡检点 JSON"]')
    const pointSet={coordinateSystem:'LOCAL_ENU',inspectionPoints:[{id:'Q1',position:[40,50,80],dwellSeconds:1}]}
    Object.defineProperty(pointsFile,'files',{configurable:true,value:[{name:'my-points.json',size:100,text:async()=>JSON.stringify(pointSet)}]})
    pointsFile.dispatchEvent(new Event('change'))
    await waitFor(()=>host.textContent.includes('my-points.json'))
    const zoneFile=host.querySelector('[aria-label="禁飞区 JSON 文件"]')
    const noFlyZones=[{xM:60,yM:65,radiusM:5,minAltitudeM:20,maxAltitudeM:120}]
    Object.defineProperty(zoneFile,'files',{value:[{size:100,text:async()=>JSON.stringify({noFlyZones})}]})
    zoneFile.dispatchEvent(new Event('change'))
    await waitFor(()=>assignmentPreview?.noFlyZones.length===1)
    choose('[aria-label="无人机数量"]','5')
    await nextTick()
    assert.equal(host.querySelectorAll('.aircraft-draft').length,0)
    assert.equal(host.querySelector(baseMode).value,'auto')
    assignmentPayload=null
    host.querySelector('form').dispatchEvent(new Event('submit',{cancelable:true}))
    await waitFor(()=>assignmentPayload)
    assert.equal(assignmentPayload.options.tasks.length,5)
    assert.ok(assignmentPayload.options.tasks.every(t=>!('start' in t)&&!('goal' in t)))
    assert.equal(assignmentPayload.options.maxDurationSeconds,600)
    assert.deepEqual(assignmentPayload.options.noFlyZones,noFlyZones)
    await waitFor(()=>!host.querySelector('.primary').disabled)
    choose(baseMode,'shared')
    await nextTick()
    assert.equal(host.querySelector(baseMode).value,'shared')
    setInput(host.querySelector('[aria-label="基地 X"]'),'25')
    setInput(host.querySelector('[aria-label="基地 Y"]'),'30')
    const durationField=[...host.querySelectorAll('label')].find(label=>label.textContent.includes('最大航程时间')).querySelector('input')
    setInput(durationField,'450')
    await nextTick()
    assignmentPayload=null
    host.querySelector('form').dispatchEvent(new Event('submit',{cancelable:true}))
    await waitFor(()=>assignmentPayload)
    assert.deepEqual(assignmentPayload.options.unassignedWaypoints,pointSet.inspectionPoints)
    assert.equal(assignmentPayload.options.presenceMode,'mission-active')
    assert.equal(assignmentPayload.options.maxDurationSeconds,450)
    assert.deepEqual(assignmentPayload.options.tasks.map(t=>t.earliestDepartureSeconds),[0,12,24,36,48])
    assert.ok(assignmentPayload.options.tasks.every(t=>String(t.start)==='25,30,60'&&String(t.goal)==='25,30,60'))
    await waitFor(()=>!host.querySelector('.primary').disabled)
    const missionFile=host.querySelector('[aria-label="完整巡检任务 JSON"]')
    const mission={mission:{mission_type:'closed_loop_inspection',uav_count:2,depots:[[20,20,60]],launch_interval_s:12,
      scene_reference:{scene_lonlat_bbox:[113,23,113.001,23.001]},inspection_points:[
        {point_id:'P7',position:[40,50,80],assigned_uav:'UAV2',visit_order:1}]}}
    Object.defineProperty(missionFile,'files',{configurable:true,value:[{name:'mission.json',size:100,text:async()=>JSON.stringify(mission)}]})
    missionFile.dispatchEvent(new Event('change'))
    await waitFor(()=>host.querySelector('.mission-assignment'))
    const mode='.mission-assignment select', count='[aria-label="无人机数量"]'
    assert.equal(host.querySelector(count).value,'2')
    choose(count,'4')
    await nextTick()
    assert.equal(assignmentPreview.tasks.length,4)
    choose(mode,'fixed')
    await nextTick()
    assert.equal(host.querySelector(count).value,'2')
    assert.equal(host.querySelector(count).disabled,true)
    assert.equal(assignmentPreview.tasks[1].waypoints[0].id,'P7')
    choose(mode,'auto')
    await nextTick()
    assert.equal(host.querySelector(count).value,'4')
    host.querySelector('.mission-assignment input[type=checkbox]').click()
    await nextTick()
    assignmentPayload=null
    host.querySelector('form').dispatchEvent(new Event('submit',{cancelable:true}))
    await waitFor(()=>assignmentPayload||host.querySelector('[role="alert"]'))
    assert.ok(assignmentPayload,host.querySelector('[role="alert"]')?.textContent)
    assert.equal(assignmentPayload.options.tasks.length,4)
    assert.equal(assignmentPayload.options.unassignedWaypoints[0].id,'P7')
    await waitFor(()=>!host.querySelector('.primary').disabled)
    const distinct=structuredClone(mission)
    distinct.mission.depots=[[20,20,60],[30,30,60]]
    Object.defineProperty(missionFile,'files',{value:[{name:'distinct.json',size:100,text:async()=>JSON.stringify(distinct)}]})
    missionFile.dispatchEvent(new Event('change'))
    await waitFor(()=>host.querySelector(baseMode)?.value==='file')
    assert.equal(host.querySelectorAll('.aircraft-draft').length,0)
    assert.notDeepEqual(assignmentPreview.tasks[0].start,assignmentPreview.tasks[1].start)
    choose(count,'3')
    await nextTick()
    assert.match(host.querySelector('form [role=status]').textContent,/超过文件内的基地数量/)
    choose(baseMode,'separate')
    await nextTick()
    assert.equal(host.querySelectorAll('.aircraft-draft').length,3)
  } finally {
    assignmentApp.unmount()
    assignmentQuery.clear()
    globalThis.fetch=originalFetch
  }
  const {radioSummary}=await server.ssrLoadModule('/src/api/radioSummary.ts')
  const originalLayer=radio.result.layers[0]
  const oldSummary=radioSummary(originalLayer,-100)
  assert.equal(oldSummary.missing,1)
  assert.ok(Math.abs(oldSummary.coverage-100/3)<1e-8)
  const newSummary=radioSummary({...originalLayer,rssDbm:[-90,-105,null],sampleSource:[1,3,0]},-100)
  assert.equal(newSummary.completeness,100)
  assert.equal(newSummary.coverage,50)
  assert.equal(newSummary.indoor,1)
  assert.equal(newSummary.shadow,1)
  const nativeLayer={...originalLayer,rssDbm:[-90,-105,null],sampleSource:[1,4,5]}
  const nativeSummary=radioSummary(nativeLayer,-100)
  assert.equal(nativeSummary.indoorSamples,1)
  assert.equal(nativeSummary.mean,-90)
  assert.equal(nativeSummary.coverage,50)
  assert.equal(nativeSummary.completeness,50)
  const {RadioResult}=await server.ssrLoadModule('/src/components/RadioResult.tsx')
  const heights=[1.5,60,120]
  const allLayers=heights.map(heightM=>({...nativeLayer,heightM,cellCenters:originalLayer.cellCenters.map(([x,y])=>[x,y,heightM])}))
  const layersApp=createApp({render:()=>h(RadioResult,{value:{...radio.result,radioLayerSchemaVersion:5,layers:allLayers},initialHeight:60})})
  layersApp.provide(ssrContextKey,{modules:new Set()})
  layersApp.mount(host)
  const layerSelect=host.querySelector('.radio-result-toolbar select')
  assert.equal(layerSelect.options.length,3)
  assert.equal(layerSelect.value,'1')
  assert.match(host.textContent,/有效 \/ 室内网格/)
  assert.match(host.textContent,/室外缺样1RSS 达标率下限50\.0%/)
  layerSelect.value='2'
  layerSelect.dispatchEvent(new Event('change'))
  await nextTick()
  assert.match(host.querySelector('.result-parameter-strip').textContent,/120 m/)
  layersApp.unmount()
  let posted=0,opened=null
  const existing={...radio,created_at:'2026-07-01T09:00:00Z',updated_at:'2026-07-01T09:01:15Z',result:{...radio.result,radioLayerSchemaVersion:5,layers:[nativeLayer]}}
  let expectedHeights=[121]
  const options={heightsM:[120],gridResolutionM:25,includeSectorPower:true}
  globalThis.fetch=async(path,request)=>{
    const {pathname}=new URL(path,'http://localhost')
    if(request.method==='POST'){
      posted++
      const payload=JSON.parse(request.body)
      assert.deepEqual(payload.options.heightsM,expectedHeights)
      return respond({...radio,id:'new-radio',state:'QUEUED',result:undefined})
    }
    if(pathname.endsWith('/jobs'))return respond({rows:[existing],total:1})
    if(pathname.endsWith('/input'))return respond({options})
    if(pathname.endsWith('/result'))return respond(existing)
    return Response.json({code:404},{status:404})
  }
  const app6=createApp({render:()=>h(QuickRadio,{
    project:'p',scene:'s',version:1,document:{bounds:{widthM:100,lengthM:100,maxAltitudeM:200},baseStations:[{sectors:[{}]}]},
    onOpen:(job,height)=>{opened=[job.id,height]},
  })})
  app6.use(VueQueryPlugin,{queryClient})
  app6.provide(ssrContextKey,{modules:new Set()})
  try {
    app6.mount(host)
    const field=host.querySelector('input[type=text]')
    const setHeight=height=>{field.value=height;field.dispatchEvent(new Event('input'))}
    setHeight('120')
    const reuse=await waitFor(()=>host.querySelector('form .secondary:not([disabled])'))
    assert.equal(reuse.textContent,'查看已有结果')
    assert.equal(host.querySelector('form .primary').disabled,true)
    reuse.click()
    assert.deepEqual(opened,['radio-one',120])
    assert.equal(posted,0)
    setHeight('121')
    const compute=await waitFor(()=>host.querySelector('form .primary:not([disabled])'))
    assert.match(host.textContent,/75 秒（同网格、同层数的历史用时/)
    assert.equal(compute.textContent,'计算此高度')
    compute.form.dispatchEvent(new Event('submit',{cancelable:true}))
    await waitFor(()=>opened?.[0]==='new-radio')
    assert.deepEqual(opened,['new-radio',121])
    assert.equal(posted,1)
    expectedHeights=[1.5,60,120]
    setHeight('1.5, 60，120')
    const batch=await waitFor(()=>host.querySelector('form .primary:not([disabled])'))
    assert.equal(batch.textContent,'计算各高度')
    batch.form.dispatchEvent(new Event('submit',{cancelable:true}))
    await waitFor(()=>posted===2&&opened?.[1]===1.5)
  }finally{
    app6.unmount()
    queryClient.clear()
    globalThis.fetch=originalFetch
  }
  console.log('Vue DOM regression checks passed: controls, workbench navigation, record folding, theme and replay visibility')
} finally {
  await server.close()
  await window.happyDOM.close()
}
