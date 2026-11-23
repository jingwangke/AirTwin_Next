import { defineComponent, shallowRef, onMounted, onScopeDispose, defineAsyncComponent, Teleport, nextTick } from 'vue'
import { ChevronDown, Bot } from 'lucide-vue-next'
import { useLiveDark } from '../composables/liveTheme'
import './droneCompanion.css'

const DroneModel=defineAsyncComponent(()=>import('./DroneModel'))

const storageKey='airtwin-drone-viewport-v2'
/** UI companion only: no telemetry, model polling, or access to scene state. */
export const DroneCompanion=defineComponent({
  name:'DroneCompanion',
  props:{assistantOpen:{type:Boolean,default:false}},
  emits:['open'],
  setup(props,{emit}) {
    const element=shallowRef<HTMLElement|null>(null),collapsed=shallowRef(false),dragging=shallowRef(false)
    const position=shallowRef<{x:number;y:number}|null>(null)
    const dark=useLiveDark()
    let gesture:{id:number;x:number;y:number;left:number;top:number;moved:boolean}|null=null
    let skipClick=false
    function save(){try{localStorage.setItem(storageKey,JSON.stringify({collapsed:collapsed.value,position:position.value}))}catch{/* Storage may be disabled. */}}
    function clamp(x:number,y:number){
      const width=element.value?.offsetWidth||216,height=element.value?.offsetHeight||184
      position.value={x:Math.max(4,Math.min(x,Math.max(4,window.innerWidth-width-4))),y:Math.max(4,Math.min(y,Math.max(4,window.innerHeight-height-4)))}
    }
    function resize(){if(position.value){clamp(position.value.x,position.value.y);save()}}
    function start(e:PointerEvent){
      if(e.button!==0)return
      const rect=element.value?.getBoundingClientRect()
      if(!rect)return
      gesture={id:e.pointerId,x:e.clientX,y:e.clientY,left:rect.left,top:rect.top,moved:false}
      skipClick=false;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    }
    function move(e:PointerEvent){
      if(!gesture||gesture.id!==e.pointerId)return
      const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y
      if(Math.hypot(dx,dy)>6)gesture.moved=true
      if(gesture.moved){dragging.value=true;clamp(gesture.left+dx,gesture.top+dy)}
    }
    function end(){if(gesture?.moved){skipClick=true;save()}gesture=null;dragging.value=false}
    function open(){if(skipClick){skipClick=false;return}emit('open')}
    function toggle(){collapsed.value=!collapsed.value;void nextTick(()=>{resize();save()})}
    onMounted(()=>{
      try{
        const raw=JSON.parse(localStorage.getItem(storageKey)??'null')
        collapsed.value=raw?.collapsed===true
        if(Number.isFinite(raw?.position?.x)&&Number.isFinite(raw?.position?.y))clamp(raw.position.x,raw.position.y)
      }catch{/* Ignore old or invalid layout data. */}
      window.addEventListener('resize',resize)
      window.visualViewport?.addEventListener('resize',resize)
    })
    onScopeDispose(()=>{window.removeEventListener('resize',resize);window.visualViewport?.removeEventListener('resize',resize)})
    return()=> <Teleport to="body"><aside ref={element} class={['airtwin-drone',collapsed.value&&'is-docked',dragging.value&&'is-dragging']} hidden={props.assistantOpen}
      style={{'--bg-base':dark.value?'#17232a':'#ffffff','--color-base':dark.value?'#e1ece8':'#21423e','--color-muted':dark.value?'#a4b8b3':'#647b79','--border-base':dark.value?'#39504f':'#cfded8',...(position.value?{left:`${position.value.x}px`,top:`${position.value.y}px`,right:'auto',bottom:'auto'}:{})}} aria-label="无人机助手">
      {collapsed.value?<button type="button" class="drone-docked" onClick={toggle} aria-label="展开无人机助手" title="展开无人机助手"><Bot size={19}/><span>AI</span></button>:<>
        <div class="drone-utilities"><button type="button" onClick={toggle} aria-label="收起无人机助手" title="收起"><ChevronDown size={13}/></button></div>
        <button type="button" class="drone-launch" aria-label="点击无人机打开 AI 助手" aria-haspopup="dialog" onClick={open}
          onPointerdown={start} onPointermove={move} onPointerup={end} onPointercancel={()=>{gesture=null;dragging.value=false;skipClick=false}} onLostpointercapture={end}>
          <DroneModel active={!props.assistantOpen&&!collapsed.value} dragging={dragging.value}/>
        </button>
      </>}
    </aside></Teleport>
  },
})
