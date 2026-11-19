import { computed, defineComponent, reactive, shallowRef } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { Copy, Check } from 'lucide-vue-next'
import { active, pid, spring, states, type Job } from '../api/spring'
import { formatJobTime } from '../api/jobTime'

export const jobKindLabels:Record<string,string>={RADIO_MAP:'无线覆盖',FLEET_PLAN:'航线规划',VALIDATE_SCENE:'区域校验'}

export function jobRecordDetails(kind:string,options:Record<string,unknown>) {
  const raw=kind==='RADIO_MAP'?options.heightsM:options.altitudeLayersM
  const heights=Array.isArray(raw)?raw.filter(h=>typeof h==='number'&&Number.isFinite(h)):[]
  const grid=options.gridResolutionM
  const detail=[heights.length?`${heights.join(' / ')} m`:'',typeof grid==='number'?`网格 ${grid} m`:'']
  if(kind==='FLEET_PLAN'){
    if(Array.isArray(options.tasks))detail.push(`${options.tasks.length} 架`)
    if(typeof options.minSinrDb==='number')detail.push(`SINR 门限 ${options.minSinrDb} dB`)
  }else if(kind==='RADIO_MAP'&&typeof options.includeSectorPower==='boolean')
    detail.push(options.includeSectorPower?'含扇区功率':'不含扇区功率')
  return detail.filter(Boolean)
}

export const JobRecord=defineComponent((props:{project:string;job:Job;sceneName:string;selected:boolean;onOpen:()=>void},{slots})=>{
  const copyState=shallowRef<'idle'|'copied'|'failed'>('idle')
  const input=reactive(useQuery(computed(()=>({
    queryKey:['record-input',props.project,props.job.id],
    queryFn:({signal}:{signal:AbortSignal})=>spring<{options:Record<string,unknown>}>(`${pid(props.project)}/jobs/${encodeURIComponent(props.job.id)}/input`,{signal}),
    enabled:props.job.kind==='RADIO_MAP'||props.job.kind==='FLEET_PLAN',retry:false,staleTime:Infinity,
  }))))
  const params=computed(()=>{
    const detail=input.data?.options?jobRecordDetails(props.job.kind,input.data.options):[]
    const result=props.job.result as {riskRecords?:unknown[];layers?:{samplingCoverage?:{outdoorValid?:number}}[]}|undefined
    if(Array.isArray(result?.riskRecords))detail.push(`风险 ${result.riskRecords.length} 条`)
    if(Array.isArray(result?.layers)&&result.layers.length){
      const values=result.layers.map(l=>l?.samplingCoverage?.outdoorValid)
      if(values.every((n):n is number=>typeof n==='number'&&Number.isFinite(n)))
        detail.push(`有效采样 ${values.reduce((sum,n)=>sum+n,0).toLocaleString()}`)
    }
    return detail
  })
  async function copy(){
    try{await navigator.clipboard.writeText(props.job.id);copyState.value='copied'}
    catch{copyState.value='failed'}
  }
  return ()=>{
    const job=props.job,created=job.created_at
    const title=jobKindLabels[job.kind]??job.kind
    const clock=formatJobTime(created)
    return <article class={['queue-card','job-record',props.selected&&'on']}>
      <button type="button" class="task-select" aria-pressed={props.selected} onClick={props.onOpen}>
        <span class="job-record-heading">
          <b>{title}</b>
          <span class="job-source" data-source={job.submission_source??'UNKNOWN'} title={job.submission_source==='AGENT'?'由 AI 助手生成并确认执行':job.submission_source==='PLATFORM'?'通过平台表单或 API 提交':'当前接口未提供来源'}>{job.submission_source==='AGENT'?'AI 生成':job.submission_source==='PLATFORM'?'平台提交':'来源未知'}</span>
          <span class="job-record-state" data-state={job.state}>{states[job.state]??job.state}{active(job.state)?` · ${job.progress}%`:''}</span>
        </span>
        <small>{props.sceneName} · v{job.scene_version??'—'}</small>
        {clock&&<small class="job-record-time"><time datetime={created} title={`提交时间：${formatJobTime(created,true)}（北京时间）`}>{clock}</time></small>}
        {params.value.length>0&&<span class="job-record-params">{params.value.join(' · ')}</span>}
      </button>
      <div class="job-record-actions">
        <button type="button" class="record-icon-action" onClick={()=>void copy()} title={copyState.value==='copied'?'已复制任务编号':'复制任务编号'} aria-label={`复制任务编号 ${job.id}`}>
          {copyState.value==='copied'?<Check size={14}/>:<Copy size={14}/>}
        </button>
        {slots.default?.()}
      </div>
      {copyState.value==='copied'&&<span class="job-copy-status" role="status">任务编号已复制</span>}
      {copyState.value==='failed'&&<input class="job-copy-fallback" aria-label="任务编号" readonly value={job.id} onFocus={(e:FocusEvent)=>(e.target as HTMLInputElement).select()}/>}
    </article>
  }
},{props:['project','job','sceneName','selected','onOpen']})
