import { shallowRef } from 'vue'
import { watchLifecycle } from '../composables/lifecycle'
import { useQueryClient } from '@tanstack/vue-query'
import { active, pid, springEvents, type Job, type Page } from './spring'

export function useJobEvents(getProject:()=>string,getSelectedId:()=>string) {
  const cache=useQueryClient()
  const connected=shallowRef(false)
  const setConnected=(value:boolean)=>{connected.value=value}
  watchLifecycle(()=>{
    const project=getProject(),selectedId=getSelectedId()
    let lastList=''
    let stopped=false,retry=1000,timer:ReturnType<typeof setTimeout>,watchdog:ReturnType<typeof setTimeout>
    let controller:AbortController
    setConnected(false)
    const connect=async()=>{
      controller=new AbortController()
      const alive=()=>{clearTimeout(watchdog);watchdog=setTimeout(()=>controller.abort(),12000);setConnected(true);retry=1000}
      watchdog=setTimeout(()=>controller.abort(),12000)
      try {
        await springEvents(`${pid(project)}/job-events?page=1&selectedId=${encodeURIComponent(selectedId)}`,controller.signal,raw=>{
          if(stopped)return
          const value=JSON.parse(raw) as {jobs:Page<Job>;selected:Partial<Job>}
          if(!Array.isArray(value.jobs?.rows))throw new Error('Invalid task event')
          // SSE snapshots contain only the first page, never replace the complete list with one.
          const signature=JSON.stringify(value.jobs)
          if(signature!==lastList || (selectedId && value.selected.id===selectedId && cache.getQueryData<Job>(['live-job',project,selectedId])?.state!==value.selected.state)){
            lastList=signature
            void cache.invalidateQueries({queryKey:['live-jobs',project],exact:true})
          }
          if(value.selected.id===selectedId&&value.selected.state){
            const key=['live-job',project,selectedId]
            const previous=cache.getQueryData<Job>(key)
            if(previous) {
              cache.setQueryData(key,{...previous,...value.selected})
              if(active(previous.state)&&!active(value.selected.state))void cache.invalidateQueries({queryKey:key})
            }
          }
        },()=>{if(!stopped)alive()})
      } catch { /* Low-frequency REST polling remains available while reconnecting. */ }
      finally {
        clearTimeout(watchdog)
        if(!stopped){setConnected(false);timer=setTimeout(connect,retry);retry=Math.min(retry*2,15000)}
      }
    }
    void connect()
    return()=>{stopped=true;clearTimeout(timer);clearTimeout(watchdog);controller?.abort()}
  },()=>[getProject(),getSelectedId()])
  return connected
}
