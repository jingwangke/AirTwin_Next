import { defineComponent, onMounted, reactive, ref, shallowRef } from 'vue'
import { GitBranch, Plus, Upload, X } from 'lucide-vue-next'
import { useMutation } from '@tanstack/vue-query'
import { spring, pid, type Job } from '../api/spring'
import { continuation, type FleetInput } from '../api/fleetContinuation'
import type { SceneDocument } from '../api/buildingGeometry'
import { MAX_NO_FLY_ZONES, NO_FLY_ZONE_KEYS, mergeNoFlyZones, noFlyZoneError, parseReplanZones } from '../api/noFlyZoneImport'
import type { NoFlyZone } from '../api/inspectionMission'

const zoneTypes = [{key:'riskZones',label:'风险区'},{key:'noFlyZones',label:'禁飞区'}] as const
type ZoneKey = typeof zoneTypes[number]['key']
type ZoneDraft = Record<typeof NO_FLY_ZONE_KEYS[number], string>
const captions = { xM:'中心 X / 米', yM:'中心 Y / 米', radiusM:'半径 / 米', minAltitudeM:'最低高度 / 米', maxAltitudeM:'最高高度 / 米' }
const toDraft = (zone: NoFlyZone): ZoneDraft => ({
  xM:String(zone.xM), yM:String(zone.yM), radiusM:String(zone.radiusM),
  minAltitudeM:String(zone.minAltitudeM), maxAltitudeM:String(zone.maxAltitudeM),
})
const toZone = (draft: ZoneDraft): NoFlyZone => ({
  xM:draft.xM.trim()?Number(draft.xM):NaN, yM:draft.yM.trim()?Number(draft.yM):NaN,
  radiusM:draft.radiusM.trim()?Number(draft.radiusM):NaN,
  minAltitudeM:draft.minAltitudeM.trim()?Number(draft.minAltitudeM):NaN,
  maxAltitudeM:draft.maxAltitudeM.trim()?Number(draft.maxAltitudeM):NaN,
})

export const FleetContinuation = defineComponent((props: { project: string; job: Job; input: FleetInput; radioJobId: string; document: SceneDocument; initialSecond:number; lastSecond:number; onClose:()=>void; onSubmitted: (job: Job)=>void }) => {
  const time=ref(String(props.initialSecond))
  const drafts=reactive<Record<ZoneKey, ZoneDraft[]>>({riskZones:[],noFlyZones:[]})
  const filePicker=shallowRef<HTMLInputElement|null>(null), importing=ref(false), importError=ref(''), importNote=ref('')
  const dialog=shallowRef<HTMLDialogElement|null>(null), offset=ref<{left:number;top:number}|null>(null)
  const step=Number(props.input.timeStepSeconds??1)
  const bounds=props.document.bounds
  const atLimit=(key:ZoneKey)=>(props.input[key]?.length??0)+drafts[key].length>=MAX_NO_FLY_ZONES
  onMounted(()=>dialog.value?.showModal())
  function drag(e:PointerEvent) {
    if(e.button!==0||(e.target as HTMLElement).closest('button')||!dialog.value)return
    const target=e.currentTarget as HTMLElement,rect=dialog.value.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top
    target.setPointerCapture(e.pointerId)
    const move=(p:PointerEvent)=>{offset.value={left:Math.max(8,Math.min(innerWidth-rect.width-8,p.clientX-x)),top:Math.max(8,Math.min(innerHeight-rect.height-8,p.clientY-y))}}
    target.addEventListener('pointermove',move)
    target.addEventListener('lostpointercapture',()=>target.removeEventListener('pointermove',move),{once:true})
  }
  async function importAreas(e: Event) {
    const picker=e.currentTarget as HTMLInputElement
    const file=picker.files?.[0]
    picker.value=''
    if(!file)return
    importing.value=true
    importError.value=''
    importNote.value=''
    try {
      if(file.size>1024*1024)throw Error('区域文件不能超过 1 MB。')
      const parsed=parseReplanZones(await file.text(),bounds)
      const additions=zoneTypes.map(({key,label})=>{
        const existing=[...(props.input[key]??[]),...drafts[key].map(toZone)]
        return mergeNoFlyZones(existing,parsed[key],label).slice(existing.length)
      })
      zoneTypes.forEach(({key},i)=>drafts[key].push(...additions[i].map(toDraft)))
      const [risk,noFly]=additions.map(zones=>zones.length)
      importNote.value=risk||noFly?`已导入：${risk} 个风险区、${noFly} 个禁飞区`:'文件中的区域已存在，未重复添加。'
    } catch(error) { importError.value=error instanceof Error?error.message:'区域文件读取失败。' }
    finally { importing.value=false }
  }
  const submit=reactive(useMutation({mutationFn:async()=>{
    const second=Number(time.value)
    const options=continuation(props.input,props.job.result,second)
    options.radioJobId=props.radioJobId
    const counts={riskZones:0,noFlyZones:0}
    for(const {key,label} of zoneTypes) {
      if(!drafts[key].length)continue
      const zones=drafts[key].map((draft,i)=>{
        const zone=toZone(draft), error=noFlyZoneError(zone,bounds)
        if(error)throw Error(`${label} ${i+1}：${error}`)
        return zone
      })
      const original=options[key]??[]
      const merged=mergeNoFlyZones(original,zones,label)
      counts[key]=merged.length-original.length
      if(counts[key]!==zones.length)throw Error(`${label}有重复，请移除重复区域后再提交。`)
      options[key]=merged
    }
    const {riskZones:addedRiskZones,noFlyZones:addedNoFlyZones}=counts
    const eventKind=addedRiskZones?(addedNoFlyZones?'combined':'risk'):(addedNoFlyZones?'nofly':'normal')
    options.replanContext={sourceJobId:props.job.id,eventTimeSeconds:second,eventKind,addedRiskZones,addedNoFlyZones}
    return spring<Job>(`${pid(props.project)}/jobs`,{method:'POST',body:JSON.stringify({sceneId:props.job.scene_id,sceneVersion:props.job.scene_version,kind:'FLEET_PLAN',options,requestKey:crypto.randomUUID()})})
  },onSuccess:props.onSubmitted}))
  return ()=><dialog ref={dialog} class="app-dialog job-export-dialog fleet-replan-dialog" aria-labelledby="fleet-replan-title" style={offset.value?{left:offset.value.left+'px',top:offset.value.top+'px',margin:'0',right:'auto',bottom:'auto'}:undefined} onCancel={(e:Event)=>{e.preventDefault();if(!submit.isPending)props.onClose()}}>
    <header onPointerdown={drag}><h2 id="fleet-replan-title"><GitBranch size={17}/> 航线重规划</h2><button type="button" aria-label="关闭" disabled={submit.isPending} onClick={props.onClose}><X size={18}/></button></header>
    <form onSubmit={(e:Event)=>{e.preventDefault();if(!submit.isPending&&!importing.value&&!importError.value)submit.mutate()}}>
      <div class="fleet-replan-fields">
      <div class="fleet-replan-actions">
        <label>事件时刻 / 秒<input type="number" step={step} min={step} max={props.lastSecond} required value={time.value} disabled={submit.isPending} onInput={(e:Event)=>{time.value=(e.target as HTMLInputElement).value}}/></label>
        <input ref={filePicker} type="file" accept=".json,application/json" aria-label="重规划区域 JSON 文件" hidden onChange={importAreas}/>
        <button type="button" class="btn secondary" disabled={submit.isPending||importing.value} onClick={()=>filePicker.value?.click()}><Upload size={15}/> 导入区域 JSON</button>
      </div>
      {importNote.value&&<p role="status">{importNote.value}</p>}
      {importError.value&&<div class="fleet-replan-import-error"><p role="alert" class="live-error">{importError.value}</p><button type="button" class="btn secondary" onClick={()=>{importError.value=''}}>忽略此次导入</button></div>}
      {zoneTypes.map(({key,label})=><section class="fleet-replan-zones" key={key}>
        <div class="fleet-replan-section-head">
          <h3>{label} <span>新增 {drafts[key].length} 个</span></h3>
          <button type="button" class="btn secondary" disabled={submit.isPending||importing.value||atLimit(key)} onClick={()=>drafts[key].push({xM:'',yM:'',radiusM:'50',minAltitudeM:'0',maxAltitudeM:String(bounds.maxAltitudeM)})}><Plus size={15}/> 添加{label}</button>
        </div>
        {drafts[key].map((draft,i)=><fieldset class="fleet-replan-zone" key={i} disabled={submit.isPending}>
          <legend>{label} {i+1}</legend>
          <button type="button" class="icon-button" aria-label={`移除${label} ${i+1}`} onClick={()=>drafts[key].splice(i,1)}><X size={16}/></button>
          <div class="fleet-replan-coordinates">{NO_FLY_ZONE_KEYS.map(field=><label key={field}>{captions[field]}<input type="number" step="any" required value={draft[field]} onInput={(e:Event)=>{draft[field]=(e.target as HTMLInputElement).value}}/></label>)}</div>
        </fieldset>)}
      </section>)}
      {!drafts.riskZones.length&&!drafts.noFlyZones.length&&<p>未新增区域，按原约束重规划。</p>}
      {submit.error&&<p role="alert" class="live-error">{submit.error.message}</p>}
      </div>
      <footer><button type="button" class="btn secondary" disabled={submit.isPending} onClick={props.onClose}>取消</button><button class="btn primary" disabled={submit.isPending||importing.value||!!importError.value}>{submit.isPending?'提交中…':'生成剩余航线'}</button></footer>
    </form>
  </dialog>
}, {props:['project','job','input','radioJobId','document','initialSecond','lastSecond','onClose','onSubmitted']})
