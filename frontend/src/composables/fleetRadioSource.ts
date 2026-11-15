import { computed, reactive } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { pid, spring, type Job } from '../api/spring'
import { parseRadioResult } from '../api/radioResultData'

export function useFleetRadioSource(project:()=>string, fleet:()=>Job|undefined, sourceId:()=>string|undefined) {
  const query=reactive(useQuery(computed(()=>{
    const projectId=project(), id=sourceId()
    return {
      queryKey:['fleet-monitor-radio',projectId,id], enabled:!!fleet()&&!!id,
      staleTime:Infinity, retry:false, gcTime:60_000,
      queryFn:({signal}:{signal:AbortSignal})=>spring<Job>(`${pid(projectId)}/jobs/${encodeURIComponent(id!)}/result`,{signal}),
    }
  })))
  const source=computed(()=>{
    const job=fleet(), radio=query.data, id=sourceId()
    if(!job||!id||radio?.id!==id||radio.kind!=='RADIO_MAP'||radio.state!=='SUCCEEDED'||
      !job.scene_id||job.scene_version===undefined||radio.scene_id!==job.scene_id||radio.scene_version!==job.scene_version)return
    const expected=(job.result as {radioSceneSha256?:string}|undefined)?.radioSceneSha256
    if(expected&&(radio.result as {sceneSha256?:string}|undefined)?.sceneSha256===expected)return radio.result
  })
  const grid=computed(()=>parseRadioResult(source.value))
  const status=computed(()=>{
    if(!sourceId())return 'unavailable' as const
    if(query.isError)return 'error' as const
    if(query.isPending)return 'loading' as const
    return grid.value?'ready' as const:'unavailable' as const
  })
  return {source,grid,status,retry:()=>void query.refetch()}
}
