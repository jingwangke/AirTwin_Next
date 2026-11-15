import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Window } from 'happy-dom'
import { createServer } from 'vite'

const window = new Window({url:'http://localhost/'})
for (const name of ['window','document','navigator','HTMLElement','Element','SVGElement','Node','Event','File']) {
    Object.defineProperty(globalThis,name,{value:name==='window'?window:window[name],configurable:true})
}
const { createApp, h, nextTick, ssrContextKey } = await import('vue')
const { VueQueryPlugin, QueryClient } = await import('@tanstack/vue-query')
const server = await createServer({server:{middlewareMode:true,ws:false},optimizeDeps:{noDiscovery:true,include:[]},appType:'custom'})
const originalFetch = globalThis.fetch
const queryClient = new QueryClient({defaultOptions:{mutations:{gcTime:0}}})
const host = document.createElement('div')
document.body.append(host)
let app
try {
    const { parseNoFlyZones, mergeNoFlyZones, parseReplanZones } = await server.ssrLoadModule('/src/api/noFlyZoneImport.ts')
    const { parseInspectionMission, parseInspectionPoints } = await server.ssrLoadModule('/src/api/inspectionMission.ts')
    const { TaskSetup } = await server.ssrLoadModule('/src/components/TaskSetup.tsx')
    const { FleetContinuation } = await server.ssrLoadModule('/src/components/FleetContinuation.tsx')
    // Derived using RegionImportController's projection on the Wushan buildings GeoJSON.
    const bounds={originLongitude:113.32941128122145,originLatitude:23.14719811097557,widthM:2471,lengthM:3071,maxAltitudeM:500}
    const example=await readFile(new URL('../../doc/examples/五山校区-3个禁飞区.json',import.meta.url),'utf8')
    const replanExample=await readFile(new URL('../../doc/examples/五山校区-重规划组合区域.json',import.meta.url),'utf8')
    const inspection=await readFile(new URL('../../doc/examples/五山校区-五机十五点巡检.json',import.meta.url),'utf8')
    const pointsFile=await readFile(new URL('../../doc/examples/巡检点独立导入模板.json',import.meta.url),'utf8')
    const zones=parseNoFlyZones('\uFEFF'+example,bounds)
    assert.deepEqual(zones.map(z=>[Math.round(z.xM),Math.round(z.yM)]),[[668,2350],[878,1125],[1268,840]])
    assert.deepEqual(mergeNoFlyZones(zones,zones),zones)
    const mission=parseInspectionMission(JSON.parse(inspection),{bounds})
    const points=parseInspectionPoints(JSON.parse(pointsFile),{bounds})
    assert.equal(points.length,15)
    assert.ok(points.every(({position:[x,y,z]})=>zones.every(zone=>z<zone.minAltitudeM-2||z>zone.maxAltitudeM+2||Math.hypot(x-zone.xM,y-zone.yM)>zone.radiusM+2)), 'Independent inspection sample must not put a mandatory point inside a no-fly zone')
    assert.ok(zones.every(z=>mission.tasks.every(task=>[task.start,task.goal,...task.waypoints.map(w=>w.position)].every(
        ([x,y])=>Math.hypot(x-z.xM,y-z.yM)>z.radiusM+2))), 'Sample must leave inspection points and depot accessible')
    const local={xM:1,yM:2,radiusM:10}, serialize=(zone,opts={})=>JSON.stringify({noFlyZones:[zone],...opts})
    assert.deepEqual(parseNoFlyZones(serialize(local),bounds),[{...local,minAltitudeM:0,maxAltitudeM:500}])
    assert.throws(()=>parseNoFlyZones(serialize({...local,xM:-1}),bounds),/超出当前仿真区域/)
    assert.throws(()=>parseNoFlyZones(serialize({...local,radiusM:.01}),bounds),/半径/)
    assert.throws(()=>parseNoFlyZones(serialize({...local,minAltitudeM:120,maxAltitudeM:20}),bounds),/最高高度/)
    assert.throws(()=>parseNoFlyZones(serialize({...local,radiusM:'10'}),bounds),/必须是有效数字/)
    assert.throws(()=>parseNoFlyZones(serialize(local,{coordinateFrame:'UNKNOWN'}),bounds),/坐标系/)
    assert.throws(()=>parseNoFlyZones(serialize({...local,shape:'polygon'}),bounds),/不支持的字段/)
    assert.throws(()=>parseNoFlyZones('{',bounds),/有效的 JSON/)
    assert.throws(()=>parseNoFlyZones(JSON.stringify({noFlyZones:Array(101).fill(local)}),bounds),/1–100/)
    assert.throws(()=>mergeNoFlyZones(Array.from({length:100},(_,i)=>({...local,xM:i,minAltitudeM:0,maxAltitudeM:500})),zones),/最多支持 100/)

    let preview, submitted, finished
    globalThis.fetch=async(url,req)=>{
        assert.equal(url,'/spring/airtwin/projects/p/jobs')
        assert.equal(req.method,'POST')
        submitted=JSON.parse(req.body)
        return Response.json({code:200,data:{id:'example-job'}})
    }
    app=createApp({render:()=>h(TaskSetup,{project:'p',scene:'wushan',version:1,document:{bounds},kind:'FLEET_PLAN',
        onPreview:value=>{preview=value},onSubmitted:value=>{finished=value}})})
    app.use(VueQueryPlugin,{queryClient})
    app.provide(ssrContextKey,{modules:new Set()})
    app.mount(host)
    assert.doesNotMatch(host.textContent,/无线覆盖由系统自动准备|坐标使用区域局部坐标|圆柱禁飞区/)
    const tick=async()=>{await new Promise(resolve=>setTimeout(resolve,0));await nextTick()}
    const upload=async(input,text,name)=>{
        Object.defineProperty(input,'files',{value:[new File([text],name)],configurable:true})
        input.dispatchEvent(new Event('change'))
        await tick()
    }
    const input=host.querySelector('[aria-label="禁飞区 JSON 文件"]')
    const zoneSummary=input.closest('details').querySelector('summary')
    await upload(input,example,'zones.json')
    assert.match(zoneSummary.textContent,/禁飞区\s*3 个/)
    assert.deepEqual(preview.noFlyZones,zones)
    await upload(input,example,'zones.json')
    assert.match(zoneSummary.textContent,/禁飞区\s*3 个/)
    await upload(input,'{}','invalid.json')
    assert.match(host.querySelector('[role=alert]').textContent,/noFlyZones/)
    assert.deepEqual(preview.noFlyZones,zones)
    await upload(host.querySelector('[aria-label="巡检点 JSON"]'),pointsFile,'points.json')
    const count=host.querySelector('[aria-label="无人机数量"]')
    count.value='5'
    count.dispatchEvent(new Event('change'))
    await nextTick()
    assert.equal(preview.unassignedWaypoints.length,15)
    assert.deepEqual(preview.noFlyZones,zones)
    assert.equal(host.querySelector('.primary').disabled,false)
    host.querySelector('form').dispatchEvent(new Event('submit',{cancelable:true}))
    for(let i=0;i<20&&!finished;i++)await tick()
    assert.equal(finished?.id,'example-job')
    assert.equal(submitted.kind,'FLEET_PLAN')
    assert.deepEqual(submitted.options.noFlyZones,zones)
    assert.equal(submitted.options.tasks.length,5)
    assert.deepEqual(submitted.options.unassignedWaypoints,points)
    assert.equal(submitted.options.maxDurationSeconds,600)
    console.log('No-fly zone import: Wushan projection, validation, map preview and fleet submission passed.')

    const combined=parseReplanZones(replanExample,bounds)
    assert.equal(combined.riskZones.length,1)
    assert.equal(combined.noFlyZones.length,1)
    assert.equal(mergeNoFlyZones(zones,combined.noFlyZones).length,4)
    for(const zone of [...combined.riskZones,...combined.noFlyZones]) {
        assert.ok(mission.tasks.every(task=>[task.start,task.goal,...task.waypoints.map(w=>w.position)].every(
            ([x,y,z])=>z<zone.minAltitudeM-2||z>zone.maxAltitudeM+2||Math.hypot(x-zone.xM,y-zone.yM)>zone.radiusM+2)))
    }
    assert.deepEqual(parseReplanZones(example,bounds),{riskZones:[],noFlyZones:zones})
    assert.deepEqual(parseReplanZones(JSON.stringify({riskZones:[local]}),bounds).noFlyZones,[])
    assert.throws(()=>parseReplanZones(JSON.stringify({riskZones:[local],noFlyZones:[{...local,xM:-1}]}),bounds),/禁飞区/)
    app.unmount()
    finished=submitted=undefined
    const source={id:'source',scene_id:'wushan',scene_version:1,result:{paths:[{
        uavId:'UAV1',points:[[100,100,20],[200,100,20]],timesSeconds:[0,10],waypointVisits:[],
    }]}}
    app=createApp({render:()=>h(FleetContinuation,{project:'p',job:source,
        input:{presenceMode:'mission-active',tasks:[{uavId:'UAV1',start:[100,100,20],goal:[200,100,20],waypoints:[]}],noFlyZones:[zones[0]]},
        radioJobId:'radio',document:{bounds},initialSecond:5,lastSecond:9,onClose:()=>{},onSubmitted:value=>{finished=value}})})
    app.use(VueQueryPlugin,{queryClient})
    app.provide(ssrContextKey,{modules:new Set()})
    app.mount(host)
    const replanInput=host.querySelector('[aria-label="重规划区域 JSON 文件"]')
    await upload(replanInput,replanExample,'combined.json')
    await upload(replanInput,example,'existing.json')
    assert.match(host.textContent,/风险区\s*新增 1 个/)
    assert.match(host.textContent,/禁飞区\s*新增 3 个/)
    await upload(replanInput,'{}','invalid.json')
    assert.equal(host.querySelector('.primary').disabled,true)
    assert.match(host.textContent,/禁飞区\s*新增 3 个/)
    ;[...host.querySelectorAll('button')].find(b=>b.textContent==='忽略此次导入').click()
    await nextTick()
    assert.equal(host.querySelector('.primary').disabled,false)
    host.querySelector('form').dispatchEvent(new Event('submit',{cancelable:true}))
    for(let i=0;i<20&&!finished;i++)await tick()
    assert.equal(finished?.id,'example-job')
    assert.deepEqual(submitted.options.replanContext,{sourceJobId:'source',eventTimeSeconds:5,eventKind:'combined',addedRiskZones:1,addedNoFlyZones:3})
    assert.deepEqual(submitted.options.riskZones,combined.riskZones)
    assert.deepEqual(submitted.options.noFlyZones,[zones[0],...combined.noFlyZones,zones[1],zones[2]])
    assert.deepEqual(submitted.options.tasks[0].start,[150,100,20])
    console.log('Fleet continuation: imported both area types, preserved original constraints and submitted a combined replan.')
} finally {
    app?.unmount()
    queryClient.clear()
    globalThis.fetch=originalFetch
    await server.close()
    await window.happyDOM.close()
}
