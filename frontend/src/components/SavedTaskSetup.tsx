import { computed, defineComponent, reactive, ref, shallowRef } from 'vue'
import { useMutation } from '@tanstack/vue-query'
import { pid, spring, type Job } from '../api/spring'
import { radioPreflight } from '../api/radioPreflight'
import type { SceneDocument } from '../api/buildingGeometry'
import type { InspectionPoint, NoFlyZone } from '../api/inspectionMission'

type FleetTask = {uavId:string; start?:number[]; goal?:number[]; earliestDepartureSeconds?:number; latestArrivalSeconds?:number; waypoints?:InspectionPoint[]}
const fleetFields = [
  ['gridResolutionM','规划网格 / 米',10,2,100],
  ['speedMps','速度 / m/s',10,.1,100],
  ['climbSpeedMps','爬升速度 / m/s',3,.1,10],
  ['descentSpeedMps','下降速度 / m/s',3,.1,10],
  ['safetyMarginM','建筑避障距离 / 米',2,0,100],
  ['horizontalSeparationM','水平机间距 / 米',5,.1,100],
  ['verticalSeparationM','垂直机间距 / 米',3,.1,100],
  ['minSinrDb','最低 SINR / dB',-8,-50,100],
  ['maxDurationSeconds','最大航程时间 / 秒',120,1,600],
] as const
const zoneFields = [['xM','中心 X'],['yM','中心 Y'],['radiusM','半径'],['minAltitudeM','最低高度'],['maxAltitudeM','最高高度']] as const
const parseHeights=(text:string)=>text.trim()?text.trim().split(/[,，\s]+/).map(Number):[]
const sortedHeights=(heights:readonly number[])=>[...heights].sort((a,b)=>a-b)

export const SavedTaskSetup=defineComponent((props:{
  project:string;scene:string;version:number;document:SceneDocument;kind:string;sourceJobId:string;recordBusy:boolean;
  original:Record<string,unknown>;onSubmitted:(job:Job,height?:number)=>void;
})=>{
  const radio=props.kind==='RADIO_MAP', fleet=props.kind==='FLEET_PLAN', validation=props.kind==='VALIDATE_SCENE'
  const continuation=fleet&&props.original.replanContext!=null
  const draft=reactive(JSON.parse(JSON.stringify(props.original)) as Record<string,unknown>)
  const layerKey=radio?'heightsM':'altitudeLayersM'
  const originalLayers=Array.isArray(draft[layerKey])?draft[layerKey] as number[]:[]
  const layers=shallowRef(originalLayers.join(', '))
  const grid=shallowRef(String(draft.gridResolutionM??10))
  const power=shallowRef(draft.includeSectorPower===true)
  const bounds=props.document.bounds
  const tasks=Array.isArray(draft.tasks)?draft.tasks as FleetTask[]:[]
  const pending=Array.isArray(draft.unassignedWaypoints)?draft.unassignedWaypoints as InspectionPoint[]:[]
  const zones=ref(Array.isArray(draft.noFlyZones)?(draft.noFlyZones as NoFlyZone[]).map(zone=>({...zone,minAltitudeM:zone.minAltitudeM??0,maxAltitudeM:zone.maxAltitudeM??bounds.maxAltitudeM})):[])
  const editable=radio||fleet&&!continuation
  // Compare effective form values, including defaults shown for older jobs.
  const signature=()=>{
    const heights=sortedHeights(parseHeights(layers.value))
    if(radio)return JSON.stringify([heights,grid.value.trim()?Number(grid.value):null,power.value])
    const duration=Number(draft.maxDurationSeconds??120)
    const points=(items:InspectionPoint[])=>items.map(p=>[p.position,p.dwellSeconds??0])
    return JSON.stringify([
      heights,fleetFields.map(([key,,fallback])=>draft[key]??fallback),draft.autoDepotHeightM,
      tasks.map(t=>[t.start,t.goal,t.earliestDepartureSeconds??0,t.latestArrivalSeconds??duration,points(t.waypoints??[])]),
      points(pending),zones.value.map(zone=>zoneFields.map(([key])=>zone[key])),
    ])
  }
  const originalSignature=editable?signature():null
  const changed=computed(()=>editable&&signature()!==originalSignature)
  const number=(value:unknown,label:string,min:number,max:number)=>{
    if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)throw Error(`${label}需在 ${min}–${max} 范围内。`)
    return value
  }
  const submit=reactive(useMutation({mutationFn:async()=>{
    if(!changed.value||props.recordBusy)throw Error('请先修改计算参数。')
    let options:Record<string,unknown>={...draft}
    let height:number|undefined
    if(radio){
      const check=radioPreflight(props.document,layers.value,grid.value,power.value)
      if(check.error)throw Error(check.error)
      options={...options,...check.options};height=check.options.heightsM[0]
    }else if(fleet){
      const heights=parseHeights(layers.value)
      if(!layers.value.trim()||heights.length>8||new Set(heights).size!==heights.length)throw Error('请填写 1–8 个不重复的规划高度。')
      heights.forEach(z=>number(z,'规划高度',.1,bounds.maxAltitudeM))
      const spacing=number(draft.gridResolutionM??10,'规划网格',2,100)
      if((Math.floor(bounds.widthM/spacing)+1)*(Math.floor(bounds.lengthM/spacing)+1)*heights.length>100000)throw Error('规划网格超过 10 万节点，请增大间距。')
      if(draft.autoDepotHeightM!==undefined&&!heights.includes(number(draft.autoDepotHeightM,'自动基地高度',.1,bounds.maxAltitudeM)))throw Error('规划高度需包含自动基地高度。')
      if(!tasks.length)throw Error('此任务没有可用的机队配置。')
      for(const [key,label,fallback,min,max] of fleetFields)number(draft[key]??fallback,label,min,max)
      const duration=Number(draft.maxDurationSeconds??120), dt=Number(draft.timeStepSeconds??1)
      const aligned=(n:number)=>Math.abs(n/dt-Math.round(n/dt))<1e-7
      if(!aligned(duration))throw Error(`最大航程时间须为 ${dt} 秒的整数倍。`)
      const position=(p:number[],label:string)=>p.forEach((v,i)=>number(v,`${label} ${'XYZ'[i]}`,0,[bounds.widthM,bounds.lengthM,bounds.maxAltitudeM][i]))
      const point=(p:InspectionPoint)=>{position(p.position,p.id);if(!aligned(number(p.dwellSeconds??0,'停留时间',0,120)))throw Error(`${p.id} 停留时间须为 ${dt} 秒的整数倍。`)}
      pending.forEach(point)
      for(const task of tasks){
        const from=number(task.earliestDepartureSeconds??0,`${task.uavId} 最早起飞`,0,duration)
        const to=number(task.latestArrivalSeconds??duration,`${task.uavId} 最迟到达`,from,duration)
        if(!aligned(from)||!aligned(to))throw Error(`${task.uavId} 起飞和到达时间须为 ${dt} 秒的整数倍。`)
        if(task.start)position(task.start,`${task.uavId} 起点`)
        if(task.goal)position(task.goal,`${task.uavId} 终点`)
        task.waypoints?.forEach(point)
      }
      for(const [i,z] of zones.value.entries()){
        number(z.xM,`禁飞区 ${i+1} 中心 X`,0,bounds.widthM);number(z.yM,`禁飞区 ${i+1} 中心 Y`,0,bounds.lengthM)
        number(z.radiusM,`禁飞区 ${i+1} 半径`,.1,100000);number(z.minAltitudeM,`禁飞区 ${i+1} 最低高度`,0,bounds.maxAltitudeM)
        number(z.maxAltitudeM,`禁飞区 ${i+1} 最高高度`,z.minAltitudeM,bounds.maxAltitudeM)
      }
      options={...options,altitudeLayersM:heights,noFlyZones:zones.value}
      // Reuse the same explicit source only while the sampling dimensions stay compatible.
      if(spacing!==(props.original.gridResolutionM??10)||heights.length!==originalLayers.length||!heights.every(z=>originalLayers.includes(z)))delete options.radioJobId
    }
    const job=await spring<Job>(`${pid(props.project)}/jobs/${encodeURIComponent(props.sourceJobId)}/rerun`,{method:'POST',body:JSON.stringify({sceneId:props.scene,sceneVersion:props.version,kind:props.kind,options,requestKey:crypto.randomUUID()})})
    return {job,height}
  },onSuccess:({job,height})=>props.onSubmitted(job,height)}))
  const numeric=(label:string,value:unknown,update:(v:number)=>void)=><label key={label}>{label}<input type="number" step="any" required value={typeof value==='number'&&Number.isFinite(value)?value:''} onInput={(e:Event)=>update((e.target as HTMLInputElement).valueAsNumber)}/></label>
  const xyz=(values:number[],label:string)=><div class="fleet-setup-grid">{values.map((v,i)=>numeric(`${label}${label?' ':''}${'XYZ'[i]}`,v,next=>{values[i]=next}))}</div>
  const pointFields=(points:InspectionPoint[])=><>{points.map((p,i)=><fieldset key={i}><legend>{p.id??`P${i+1}`}</legend>{xyz(p.position,'')}{numeric('停留 / 秒',p.dwellSeconds??0,v=>{p.dwellSeconds=v})}</fieldset>)}</>
  return ()=> <form class={['task-setup','saved-task-setup',fleet&&'fleet-setup']} onSubmit={(e:Event)=>{e.preventDefault();if(changed.value&&!submit.isPending&&!props.recordBusy)submit.mutate()}}>
    {radio&&<>
      <label>高度（米，逗号分隔）<input required value={layers.value} onInput={(e:Event)=>{layers.value=(e.target as HTMLInputElement).value}}/></label>
      <label>网格间距（米）<input type="number" required min="1" max="1000" step="any" value={grid.value} onInput={(e:Event)=>{grid.value=(e.target as HTMLInputElement).value}}/></label>
      <label class="saved-sector-power"><input type="checkbox" checked={power.value} onChange={(e:Event)=>{power.value=(e.target as HTMLInputElement).checked}}/>保存分扇区功率</label>
    </>}
    {fleet&&!continuation&&<>
      <label>规划高度（米，逗号分隔）<input required value={layers.value} onInput={(e:Event)=>{layers.value=(e.target as HTMLInputElement).value}}/></label>
      <div class="fleet-setup-grid fleet-setup-grid--two">{fleetFields.slice(0,2).map(([k,label,initial])=>numeric(label,draft[k]??initial,v=>{draft[k]=v}))}</div>
      <details class="fleet-setup-disclosure fleet-setup-section"><summary><span>机队与任务分配</span><small>{tasks.length} 架 · {pending.length+tasks.reduce((sum,t)=>sum+(t.waypoints?.length??0),0)} 个巡检点</small></summary>
        <p class="fleet-setup-note">{pending.length?'自动分配与排序':'沿用原任务分配'}</p>
        {draft.autoDepotHeightM!==undefined&&numeric('自动基地高度 / 米',draft.autoDepotHeightM,v=>{draft.autoDepotHeightM=v})}
        {pending.length>0&&<details><summary>待分配巡检点</summary>{pointFields(pending)}</details>}
        {tasks.map(t=><details key={t.uavId} class="aircraft-draft"><summary>{t.uavId}</summary>
          {t.start&&xyz(t.start,'起点')}{t.goal&&xyz(t.goal,'终点')}
          <div class="fleet-setup-grid fleet-setup-grid--two">
            {numeric('最早起飞 / 秒',t.earliestDepartureSeconds??0,v=>{t.earliestDepartureSeconds=v})}
            {numeric('最迟到达 / 秒',t.latestArrivalSeconds??draft.maxDurationSeconds??120,v=>{t.latestArrivalSeconds=v})}
          </div>
          {t.waypoints?.length?pointFields(t.waypoints):null}
        </details>)}
      </details>
      <details class="fleet-setup-disclosure fleet-setup-section"><summary><span>禁飞区</span><small>{zones.value.length} 个</small></summary>
        {zones.value.map((z,i)=><fieldset key={i}><legend>NFZ{i+1}</legend><div class="fleet-setup-grid fleet-setup-grid--two">{zoneFields.map(([k,label])=>numeric(`${label} / 米`,z[k],v=>{z[k]=v}))}</div>
          <button type="button" class="fleet-setup-text-action" onClick={()=>{zones.value=zones.value.filter((_,j)=>i!==j)}}>删除禁飞区</button></fieldset>)}
        <button type="button" class="btn secondary" disabled={zones.value.length>=100} onClick={()=>{zones.value=[...zones.value,{xM:bounds.widthM/2,yM:bounds.lengthM/2,radiusM:50,minAltitudeM:0,maxAltitudeM:bounds.maxAltitudeM}]}}>＋ 添加禁飞区</button>
      </details>
      <details class="fleet-setup-disclosure fleet-setup-section"><summary>安全与通信约束</summary>
        <div class="fleet-setup-grid fleet-setup-grid--two">{fleetFields.slice(2).map(([k,label,initial])=>numeric(label,draft[k]??initial,v=>{draft[k]=v}))}</div>
      </details>
    </>}
    {validation&&<p>此任务没有可修改的计算参数。</p>}
    {continuation&&<p>此记录从指定事件时刻接续原航迹。要修改重规划条件，请在原航迹的回放中使用「航线重规划」。</p>}
    {!(radio||fleet||validation)&&<p>此类历史任务暂不支持在此修改。</p>}
    <details class="saved-task-input"><summary>原任务参数</summary><pre>{JSON.stringify(props.original,null,2)}</pre></details>
    {submit.error&&<p class="live-error" role="alert">{submit.error.message}</p>}
    {editable&&<button class="btn primary" disabled={submit.isPending||props.recordBusy||!changed.value}
      title={props.recordBusy?'此记录正在计算':!changed.value?'请先修改计算参数':undefined}>{submit.isPending?'提交中…':'计算'}</button>}
  </form>
},{props:['project','scene','version','document','kind','sourceJobId','recordBusy','original','onSubmitted']})
