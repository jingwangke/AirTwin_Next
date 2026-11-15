import { states, type Job } from './spring'
import { formatJobTime } from './jobTime'

export const recordIdOf=(job:Job)=>job.record_id??job.id
export const jobVersionLabel=(job:Job)=>
  `${formatJobTime(job.created_at,true)??job.id.slice(0,8)} · ${states[job.state]??job.state}`

/** The API still lists individual runs; the workbench shows one card per record. */
export function groupJobRecords(jobs:readonly Job[]) {
  const groups=new Map<string,Job[]>()
  const order=new Map(jobs.map((job,index)=>[job.id,index]))
  for(const job of jobs){
    const key=recordIdOf(job)
    const runs=groups.get(key)
    if(runs)runs.push(job)
    else groups.set(key,[job])
  }
  return [...groups.entries()].map(([id,runs])=>{
      runs.sort((a,b)=>(b.run_number??1)-(a.run_number??1))
      // After the first run is deleted, anchor the card to the oldest surviving run.
      const position=order.get(id)??order.get(runs[runs.length-1].id)!
      return {id,runs,latest:runs[0],position}
    })
    .sort((a,b)=>a.position-b.position)
}
