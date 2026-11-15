import { defineComponent, shallowRef } from 'vue'
import type { Job } from '../api/spring'
import { tracksFrom } from '../api/replay'
import { formatJobTime } from '../api/jobTime'

type Assignment={uavId:string;start?:number[];goal?:number[];waypoints?:{id:string}[]}
type Risk={uavId:string;startSeconds:number;endSeconds:number;minSinrDb:number;thresholdDb:number;kind:string}
type FleetOutput={taskAssignments?:Assignment[];assignment?:{model?:string;estimatedMakespanSeconds?:number;routes?:{uavId:string;estimatedSeconds:number}[]};riskRecords?:Risk[];limitations?:string[];geometryAndRadioAuditPassed?:boolean;continuousSeparationAuditPassed?:boolean}
const position=(point?:number[])=>point?.map(v=>v.toFixed(1)).join(' / ')??'—'

export const FleetResultContext=defineComponent((props:{job:Job},{slots})=>{
  const tab=shallowRef<'monitor'|'assignment'|'risks'|'log'>('monitor')
  const page=shallowRef(0)
  return ()=>{
    const result=(props.job.result??{}) as FleetOutput
    const assignments=Array.isArray(result.taskAssignments)?result.taskAssignments:null
    const automatic=Boolean(result.assignment?.model)
    const estimates=new Map(result.assignment?.routes?.map(route=>[route.uavId,route.estimatedSeconds]))
    const risks=Array.isArray(result.riskRecords)?result.riskRecords:null
    const tabs={monitor:'机队监控',assignment:'任务分配',risks:'风险记录',log:'日志'} as const
    return <section>
      <p>无人机：{tracksFrom(props.job.result).length} 架 · 风险记录：{risks?.length??'未提供'}</p>
      <div class="fleet-result-tabs" role="group" aria-label="航迹结果内容">
        {(Object.keys(tabs) as (keyof typeof tabs)[]).map(key=><button key={key} type="button" class="btn secondary" aria-pressed={tab.value===key} onClick={()=>{tab.value=key;}}>{tabs[key]}</button>)}
      </div>
      {tab.value==='monitor'&&slots.default?.()}
      {tab.value==='assignment'&&(assignments?.length
        ? <><p>{automatic?'系统自动分配':'沿用输入分配'} · {assignments.reduce((sum,item)=>sum+(item.waypoints?.length??0),0)} 个巡检点</p>
          <table class="result-table"><thead><tr><th>无人机</th><th>起点 / 终点（m）</th><th>巡检顺序</th>{automatic&&<th>预计完成（s）</th>}</tr></thead><tbody>
          {assignments.map((item,i)=><tr key={i}><td>{item.uavId}</td><td>{position(item.start)}<br/>{position(item.goal)}</td><td>{item.waypoints?.map(p=>p.id).join(' → ')||'—'}</td>{automatic&&<td>{estimates.get(item.uavId)?.toFixed(1)??'—'}</td>}</tr>)}
        </tbody></table></>:<p>{assignments?'没有任务分配记录。':'此结果未提供任务分配。'}</p>)}
      {tab.value==='risks'&&(risks?.length
        ? <><table class="result-table"><thead><tr><th>无人机</th><th>时段（s）</th><th>SINR / 门限（dB）</th></tr></thead><tbody>
          {risks.slice(page.value*20,(page.value+1)*20).map((item,i)=><tr key={i}><td>{item.uavId}</td><td>{item.startSeconds}–{item.endSeconds}</td><td>{item.minSinrDb?.toFixed(1)} / {item.thresholdDb}</td></tr>)}
        </tbody></table><div class="live-actions">
          <button class="btn secondary" disabled={page.value===0} onClick={()=>page.value--}>上一页</button>
          <span>{page.value+1} / {Math.ceil(risks.length/20)}</span>
          <button class="btn secondary" disabled={(page.value+1)*20>=risks.length} onClick={()=>page.value++}>下一页</button>
        </div></>:<p>{risks?'未记录低裕度航段。':'此结果未提供风险记录。'}</p>)}
      {tab.value==='log'&&<section>
        <h3>任务记录与审计</h3>
        <dl class="result-facts">
          <dt>提交（北京时间）</dt><dd>{formatJobTime(props.job.created_at,true)??'未提供'}</dd>
          <dt>最后更新（北京时间）</dt><dd>{formatJobTime(props.job.updated_at,true)??'未提供'}</dd>
          <dt>机间间隔审计</dt><dd>{result.continuousSeparationAuditPassed===true?'通过':result.continuousSeparationAuditPassed===false?'未通过':'未提供'}</dd>
          <dt>几何与无线审计</dt><dd>{result.geometryAndRadioAuditPassed===true?'通过':result.geometryAndRadioAuditPassed===false?'未通过':'未提供'}</dd>
        </dl>
        {result.limitations?.length&&<details><summary>算法限制</summary><ul>{result.limitations.map((line,i)=><li key={i}>{line}</li>)}</ul></details>}
        <p>当前任务接口未提供逐步运行日志。</p>
      </section>}
    </section>
  }
},{props:['job']})
