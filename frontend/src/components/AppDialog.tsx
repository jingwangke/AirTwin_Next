import { defineComponent, shallowRef, nextTick, onScopeDispose, watch } from 'vue'
import { X } from 'lucide-vue-next'

const current = shallowRef<{message:string;resolve:(answer:boolean)=>void}|null>(null)
export function confirmDialog(message:string):Promise<boolean> {
  // A second action must not leave an earlier confirmation unresolved.
  current.value?.resolve(false)
  return new Promise(resolve => { current.value={message,resolve} })
}
export const AppDialog = defineComponent({
  setup() {
    const panel=shallowRef<HTMLElement|null>(null)
    const position=shallowRef<{x:number;y:number}|null>(null)
    let previous:HTMLElement|null=null
    watch(current, value=>{if(value){position.value=null;previous=document.activeElement as HTMLElement;void nextTick(()=>panel.value?.querySelector<HTMLButtonElement>('[data-cancel]')?.focus())}})
    const close=(answer=false)=>{const request=current.value;current.value=null;position.value=null;request?.resolve(answer);previous?.focus()}
    const start=(e:PointerEvent)=>{
      if(e.button!==0 || (e.target as HTMLElement).closest('button') || !panel.value)return
      const rect=panel.value.getBoundingClientRect(), dx=e.clientX-rect.left,dy=e.clientY-rect.top
      const target=e.currentTarget as HTMLElement
      target.setPointerCapture(e.pointerId)
      const move=(event:PointerEvent)=>{position.value={x:Math.max(8,Math.min(innerWidth-rect.width-8,event.clientX-dx)),y:Math.max(8,Math.min(innerHeight-rect.height-8,event.clientY-dy))}}
      const stop=()=>{target.removeEventListener('pointermove',move);target.removeEventListener('pointerup',stop);target.removeEventListener('lostpointercapture',stop)}
      target.addEventListener('pointermove',move);target.addEventListener('pointerup',stop);target.addEventListener('lostpointercapture',stop)
    }
    const key=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){e.preventDefault();close()}
      if(e.key==='Tab'){
        const buttons=panel.value?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
        if(!buttons?.length)return
        const first=buttons[0],last=buttons[buttons.length-1]
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
        else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
      }
    }
    onScopeDispose(()=>close())
    return()=>current.value ? <div class="app-dialog-backdrop" onKeydown={key}>
      <section ref={panel} role="alertdialog" aria-modal="true" aria-labelledby="app-dialog-title" aria-describedby="app-dialog-message" class="app-dialog" style={position.value ? {position:'fixed',left:`${position.value.x}px`,top:`${position.value.y}px`,margin:0} : {}}>
        <header onPointerdown={start}><h2 id="app-dialog-title">操作确认</h2><button type="button" aria-label="关闭" onClick={()=>close()}><X size={18}/></button></header>
        <p id="app-dialog-message">{current.value.message}</p>
        <footer><button type="button" class="btn secondary" data-cancel onClick={()=>close()}>取消</button><button type="button" class="btn primary" onClick={()=>close(true)}>确认</button></footer>
      </section>
    </div> : null
  },
})
