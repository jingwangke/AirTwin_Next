import { computed, defineComponent, onScopeDispose, ref, shallowRef } from 'vue'
import { Download, X } from 'lucide-vue-next'
import { springJobExport, type Job, type JobExportFormat } from '../api/spring'
import { tracksFrom } from '../api/replay'

const fields = [
  { key:'summary', name:'任务摘要', description:'场景版本、计算参数和告警' },
  { key:'coverage', name:'无线覆盖', description:'各高度网格的 RSS 和 SINR' },
  { key:'interference', name:'干扰功率', description:'各高度网格的干扰功率' },
  { key:'communicationRisk', name:'通信风险', description:'各高度网格的风险等级' },
  { key:'tracks', name:'无人机航迹', description:'各架无人机的仿真时间及 X / Y / 高度坐标' },
  { key:'assignments', name:'任务分配', description:'各架无人机的起终点与巡检顺序' },
  { key:'visits', name:'巡检记录', description:'巡检点、到达与停留时间' },
  { key:'routeRisk', name:'航段风险', description:'风险时段、位置及 SINR 门限' },
  { key:'events', name:'重规划事件', description:'事件时刻、原任务及风险区或禁飞区参数' },
] as const
type Field = typeof fields[number]['key']

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

export const JobExport = defineComponent((props: { job?: Job; project: string }) => {
  const dialog = shallowRef<HTMLDialogElement|null>(null)
  const selectedJob = shallowRef<Job>()
  const selected = ref<Field[]>([])
  const format = ref<JobExportFormat>('xlsx')
  const busy = ref(false), error = ref('')
  const position = ref<{left:number;top:number}|null>(null)
  let request: AbortController|undefined
  const tracks=computed(()=>tracksFrom(selectedJob.value?.result))
  const hasTracks=computed(()=>tracks.value.length>0)
  const availableFormats=computed(()=>(['xlsx','csv','json'] as const).filter(ext=>ext!=='csv'||hasTracks.value))
  const available = computed(() => {
    const value = selectedJob.value?.result
    const result = value as {layers?:Record<string,unknown>[];riskRecords?:unknown[];taskAssignments?:unknown[];replanContext?:unknown}|undefined
    const layers = Array.isArray(result?.layers) ? result.layers : []
    const shown: Field[] = ['summary']
    if (layers.length) shown.push('coverage')
    if (layers.some(l=>Array.isArray(l?.interferencePowerW))) shown.push('interference')
    if (layers.some(l=>Array.isArray(l?.communicationRisk))) shown.push('communicationRisk')
    if (hasTracks.value) shown.push('tracks')
    if (Array.isArray(result?.taskAssignments)&&result.taskAssignments.length) shown.push('assignments')
    if (tracks.value.some(t=>Array.isArray((t as {waypointVisits?:unknown}).waypointVisits) && ((t as {waypointVisits?:unknown[]}).waypointVisits?.length??0)>0)) shown.push('visits')
    if (Array.isArray(result?.riskRecords)) shown.push('routeRisk')
    if (result?.replanContext) shown.push('events')
    return fields.filter(f=>shown.includes(f.key))
  })
  function open() {
    if (props.job?.state!=='SUCCEEDED'||props.job.result==null) return
    selectedJob.value=props.job
    selected.value=hasTracks.value?['tracks']:available.value.map(f=>f.key)
    format.value='xlsx'
    error.value=''
    position.value=null
    dialog.value?.showModal()
  }
  function close() { request?.abort(); dialog.value?.close() }
  onScopeDispose(()=>request?.abort())
  function drag(e:PointerEvent) {
    if(e.button!==0 || (e.target as HTMLElement).closest('button') || !dialog.value)return
    const target=e.currentTarget as HTMLElement, rect=dialog.value.getBoundingClientRect(), dx=e.clientX-rect.left,dy=e.clientY-rect.top
    target.setPointerCapture(e.pointerId)
    const move=(p:PointerEvent)=>{position.value={left:Math.max(8,Math.min(innerWidth-rect.width-8,p.clientX-dx)),top:Math.max(8,Math.min(innerHeight-rect.height-8,p.clientY-dy))}}
    target.addEventListener('pointermove',move)
    target.addEventListener('lostpointercapture',()=>target.removeEventListener('pointermove',move),{once:true})
  }
  async function submit() {
    const job=selectedJob.value
    const chosenFormat=format.value
    if(!job||busy.value||(chosenFormat==='xlsx'&&!selected.value.length))return
    const controller=new AbortController()
    request=controller
    const timeout=setTimeout(()=>controller.abort('timeout'),60000)
    busy.value=true
    error.value=''
    try {
      const blob=await springJobExport(props.project,job.id,chosenFormat,selected.value,controller.signal)
      if(controller.signal.aborted)return
      if(!blob.size)throw new Error('导出文件为空，请刷新任务结果后重试。')
      download(`airtwin-${chosenFormat==='csv'?'flight-':''}${job.id}.${chosenFormat}`,blob)
      close()
    } catch(e) {
      if(controller.signal.reason==='timeout')error.value='导出超时，请减少勾选内容后重试。'
      else if(!controller.signal.aborted)error.value=e instanceof Error?e.message:'导出失败，请重试。'
    } finally { clearTimeout(timeout); busy.value=false; request=undefined }
  }
  return ()=> <>
    <button type="button" class="export-trigger" title={props.job?.state==='SUCCEEDED'?'导出当前计算结果':'请先选择一条已完成的计算记录'} disabled={busy.value||props.job?.state!=='SUCCEEDED'||props.job.result==null} onClick={open}><Download size={14}/>导出</button>
    <dialog ref={dialog} class="app-dialog job-export-dialog" aria-labelledby="job-export-title" style={position.value?{left:position.value.left+'px',top:position.value.top+'px',margin:'0',insetInlineEnd:'auto',insetBlockEnd:'auto'}:undefined} onCancel={(e:Event)=>{e.preventDefault();close()}}>
      <header onPointerdown={drag}><h2 id="job-export-title">导出计算结果</h2><button type="button" aria-label="关闭" onClick={close}><X size={18}/></button></header>
      <form onSubmit={(e:Event)=>{e.preventDefault();void submit()}}>
        <div class="job-export-body">
          <fieldset class="job-export-format" disabled={busy.value}>
            <legend>文件格式</legend>
            <div class="job-export-formats">
              {availableFormats.value.map(ext=><label key={ext} class="job-export-format-choice">
                <input type="radio" name="job-export-format" value={ext} checked={format.value===ext} onChange={()=>{format.value=ext}}/>
                <span>.{ext}</span>
              </label>)}
            </div>
          </fieldset>
          {format.value==='xlsx'?<fieldset disabled={busy.value}><legend>选择导出内容</legend>
            {available.value.map(f=><label key={f.key} class="job-export-option">
              <input type="checkbox" checked={selected.value.includes(f.key)} onChange={(e:Event)=>{selected.value=(e.target as HTMLInputElement).checked?[...selected.value,f.key]:selected.value.filter(k=>k!==f.key)}}/>
              <span>{f.name}<small>{f.description}</small></span>
            </label>)}
          </fieldset>:<fieldset class="job-export-preview"><legend>导出内容</legend>
            {format.value==='json'&&<p>完整任务结果</p>}
            <ul>{(format.value==='csv'?available.value.filter(f=>f.key==='tracks'):available.value).map(f=><li key={f.key}>
              {f.name}{f.key==='tracks'&&<small>{tracks.value.length} 架 · {tracks.value.reduce((total,t)=>total+t.points.length,0)} 个航迹点</small>}
            </li>)}</ul>
          </fieldset>}
          {error.value&&<p class="live-error" role="alert">{error.value}</p>}
        </div>
        <footer><button type="button" class="btn secondary" onClick={close}>取消</button><button class="btn primary" disabled={busy.value||(format.value==='xlsx'&&!selected.value.length)}>{busy.value?'正在导出…':'下载文件'}</button></footer>
      </form>
    </dialog>
  </>
}, {props:['job','project']})
