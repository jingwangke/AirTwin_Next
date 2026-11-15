import { defineComponent } from 'vue'
import { active, states, type Job } from '../api/spring'
import { Replay } from './Replay'
import { RadioResult } from './RadioResult'
import type { Building, SceneDocument } from '../api/buildingGeometry'

export const JobOutcome = defineComponent((props:{job:Job;value:unknown;focusedId?:string;onFocus?:(id:string)=>void;onReplayTime?:(time:number)=>void;bounds?:SceneDocument['bounds'];buildings?:Building[]}) => () => {
  const job=props.job
  if(active(job.state)) return null
  if(job.state!=='SUCCEEDED') return <div class="map-placeholder" role={job.state==='FAILED'?'alert':'status'}><h2>{job.state==='FAILED' && job.kind==='FLEET_PLAN' ? '航线规划失败' : job.kind==='VALIDATE_SCENE' && job.state==='FAILED' ? '区域校验失败' : states[job.state] ?? job.state}</h2><p>{job.error_message || '本任务暂无可展示的结果。'}</p></div>
  if(job.kind==='RADIO_MAP') return <RadioResult value={props.value}/>
  if(job.kind==='FLEET_PLAN') return <Replay value={job.result} focusedId={props.focusedId} onFocus={props.onFocus} onTime={props.onReplayTime} bounds={props.bounds} buildings={props.buildings}/>
  if(job.kind==='VALIDATE_SCENE') {
    const report=job.result as {valid?:boolean;buildingCount?:number;stationCount?:number;warnings?:string[]}|null
    return <div class="map-placeholder"><h2>区域校验报告</h2><p>{report?.valid===true?'数据解析通过':report?.valid===false?'数据未通过校验':'未返回校验结论'}</p>
      <p>建筑：{report?.buildingCount ?? '—'} 个　基站：{report?.stationCount ?? '—'} 个</p>
      {report?.warnings?.map((warning,i)=><p key={i}>警告：{warning}</p>)}
      <p>仅校验区域数据，不代表飞行安全认证。</p></div>
  }
  return <div class="map-placeholder"><h2>任务已完成</h2><p>请在任务详情中查看结果。</p></div>
}, {props:['job','value','focusedId','onFocus','onReplayTime','bounds','buildings']})
