import { computed, defineComponent, type Ref } from 'vue'
import { Activity, Radio } from 'lucide-vue-next'
import { flightAt, fleetColors, makeFleetRadioSampler } from '../api/fleetTelemetry'
import { tracksFrom } from '../api/replay'
import type { Job } from '../api/spring'

const phases={waiting:'待起飞',flying:'飞行中',inspection:'巡检中',complete:'已完成'} as const
type ResultMeta={settings?:{minSinrDb?:number};radioScenario?:Parameters<typeof makeFleetRadioSampler>[1]}

export const FleetMonitor=defineComponent((props:{
  job:Job;radioSource?:unknown;radioStatus:'loading'|'ready'|'unavailable'|'error';onRetryRadio:()=>void;
  time:Readonly<Ref<number>>;focus:string;onFocus:(id:string)=>void
})=>{
  const meta=computed(()=>props.job.result as ResultMeta|undefined)
  const tracks=computed(()=>tracksFrom(props.job.result))
  const sample=computed(()=>makeFleetRadioSampler(props.radioSource,meta.value?.radioScenario))
  const rows=computed(()=>tracks.value.map((track,i)=>{
    const flight=flightAt(track,props.time.value)
    const live=flight.phase==='flying'||flight.phase==='inspection'
    return {id:track.uavId,color:fleetColors[i],...flight,link:live?sample.value?.(flight.position,props.time.value):null}
  }))
  const threshold=computed(()=>meta.value?.settings?.minSinrDb)
  function sinrStatus(sinr?:number) {
    if(sinr===undefined||threshold.value===undefined||!Number.isFinite(threshold.value))return undefined
    if(sinr<threshold.value)return 'low'
    return sinr-threshold.value<3?'near':'good'
  }
  const quality={low:'低于门限',near:'接近门限',good:'达到门限'} as const
  return ()=><section class="fleet-monitor" aria-label="无人机状态">
    <header class="fleet-monitor-head">
      <div><Activity size={16}/><strong>机队状态</strong></div>
      <span>{rows.value.filter(r=>r.phase==='flying'||r.phase==='inspection').length} / {rows.value.length} 在飞</span>
    </header>
    {props.radioStatus==='error'?<p class="fleet-monitor-note" role="status">通信数据读取失败 <button type="button" onClick={props.onRetryRadio}>重试</button></p>:
      props.radioStatus==='loading'?<p class="fleet-monitor-note" role="status">正在读取任务关联的无线图…</p>:
      !sample.value?<p class="fleet-monitor-note">此任务暂无可匹配的无线图。</p>:null}
    {!rows.value.length&&<p class="fleet-monitor-note">此任务没有可回放轨迹。</p>}
    {rows.value.length>0&&<div class="fleet-unit-list" aria-label="机队概览">
      <div class="fleet-list-columns" aria-hidden="true"><span>编号</span><span>状态</span><span>速度 <small>m/s</small></span><span>SINR <small>dB</small></span></div>
      {rows.value.map(r=>{
        const status=sinrStatus(r.link?.sinr)
        const label=status?quality[status]:undefined
        return <button type="button" key={r.id} class="fleet-unit" style={{'--uav-color':r.color}} aria-pressed={props.focus===r.id} onClick={()=>props.onFocus(props.focus===r.id?'':r.id)}>
          <b class="fleet-unit-name"><i/>{r.id}</b>
          <span class={['fleet-phase',(r.phase==='flying'||r.phase==='inspection')&&'fleet-phase--active']}>{phases[r.phase]}</span>
          <span class="fleet-number" aria-label={`速度 ${r.speedMps.toFixed(1)} 米每秒`}>{r.speedMps.toFixed(1)}</span>
          <span class="fleet-number fleet-sinr" data-quality={status} title={label} aria-label={r.link?`SINR ${r.link.sinr.toFixed(1)} 分贝${label?` · ${label}`:''}`:'无 SINR 数值'}>{r.link?.sinr.toFixed(1)??'—'}</span>
        </button>
      })}
    </div>}
    {rows.value.length>0&&<div class="fleet-detail-list" aria-label="各无人机详情">
      <h3>无人机详情</h3>
      {rows.value.map(unit=>{
        const status=sinrStatus(unit.link?.sinr)
        return <section key={unit.id} class={['fleet-unit-detail',props.focus===unit.id&&'fleet-unit-detail--selected']} aria-label={`${unit.id} 详情`} style={{'--uav-color':unit.color}}>
          <header><strong class="fleet-unit-name"><i/>{unit.id}</strong><span>{phases[unit.phase]}</span></header>
          <div class="fleet-coordinates">
            {unit.position.map((v,i)=><span key={i}><small>{['X 东','Y 北','H 高'][i]} / m</small><b>{v.toFixed(1)}</b></span>)}
          </div>
          <div class="fleet-unit-extra"><span>当前巡检点 <b>{unit.waypoint??'—'}</b></span><span>速度 <b>{unit.speedMps.toFixed(1)}</b> m/s</span></div>
          <div class="fleet-link"><Radio size={13}/>{unit.link?<><span>SINR <b>{unit.link.sinr.toFixed(1)}</b> dB</span><span>RSS <b>{unit.link.rss?.toFixed(1)??'—'}</b> dBm</span>{status&&<small class="fleet-sinr" data-quality={status}>{quality[status]}</small>}</>:
            <small>{unit.phase==='waiting'||unit.phase==='complete'?'未在飞行时段':sample.value?'当前位置无有效样本':'通信数据未就绪'}</small>}</div>
        </section>
      })}
    </div>}
    {Number.isFinite(threshold.value)&&<p class="fleet-monitor-note">规划门限 {threshold.value} dB</p>}
  </section>
},{props:['job','radioSource','radioStatus','onRetryRadio','time','focus','onFocus']})
