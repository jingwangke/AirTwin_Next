import { onMounted, onScopeDispose, watch, type WatchStopHandle } from 'vue'

/** DOM-dependent observers start after mount and dispose on every dependency change. */
export function watchLifecycle(effect:()=>void|(()=>void), dependencies:()=>unknown[]) {
  let stop:WatchStopHandle|undefined
  onMounted(()=>{
    stop=watch(dependencies,(_value,_old,onCleanup)=>{
      const cleanup=effect()
      if(typeof cleanup==='function')onCleanup(cleanup)
    },{immediate:true,flush:'post'})
  })
  onScopeDispose(()=>stop?.())
}
