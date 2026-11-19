import { defineComponent, shallowRef, onMounted, onScopeDispose, useId, Teleport, nextTick } from 'vue'
import { ChevronDown, Bot } from 'lucide-vue-next'
import { useLiveDark } from '../composables/liveTheme'
import './droneCompanion.css'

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
    const id='drone-'+useId().replaceAll(':','')
    let gesture:{id:number;x:number;y:number;left:number;top:number;moved:boolean}|null=null
    let skipClick=false
    function save(){try{localStorage.setItem(storageKey,JSON.stringify({collapsed:collapsed.value,position:position.value}))}catch{/* Storage may be disabled. */}}
    function clamp(x:number,y:number){
      const width=element.value?.offsetWidth||172,height=element.value?.offsetHeight||138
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
    function rotor(x:number,y:number){return <g transform={`translate(${x} ${y}) scale(1 .38)`}>
      <circle r="31" fill={`url(#${id}-rotor)`} stroke="#71efed" stroke-width="1.3" opacity=".8"/>
      <circle r="25" fill="none" stroke="#95f8f3" stroke-width=".8" stroke-dasharray="3 6" opacity=".45"/>
      <g class="drone-propeller"><path d="M-27-3Q-9-11 0 0Q9-11 27-3Q12 7 0 0Q-12 7-27-3" fill="#d3fff9" opacity=".75"/><path d="M-3-27Q-11-9 0 0Q-11 9-3 27Q7 12 0 0Q7-12-3-27" fill="#65dadb" opacity=".45"/></g>
      <circle r="5" fill="#1b3547" stroke="#a1fff3" stroke-width="2"/>
    </g>}
    return()=> <Teleport to="body"><aside ref={element} class={['airtwin-drone',collapsed.value&&'is-docked',dragging.value&&'is-dragging']} hidden={props.assistantOpen}
      style={{'--bg-base':dark.value?'#17232a':'#ffffff','--color-base':dark.value?'#e1ece8':'#21423e','--color-muted':dark.value?'#a4b8b3':'#647b79','--border-base':dark.value?'#39504f':'#cfded8',...(position.value?{left:`${position.value.x}px`,top:`${position.value.y}px`,right:'auto',bottom:'auto'}:{})}} aria-label="无人机助手">
      {collapsed.value?<button type="button" class="drone-docked" onClick={toggle} aria-label="展开无人机助手" title="展开无人机助手"><Bot size={19}/><span>AI</span></button>:<>
        <div class="drone-utilities"><button type="button" onClick={toggle} aria-label="收起无人机助手" title="收起"><ChevronDown size={13}/></button></div>
        <button type="button" class="drone-launch" aria-label="点击无人机打开 AI 助手" aria-haspopup="dialog" onClick={open}
          onPointerdown={start} onPointermove={move} onPointerup={end} onPointercancel={()=>{gesture=null;dragging.value=false;skipClick=false}} onLostpointercapture={end}>
          <svg viewBox="0 0 240 164" aria-hidden="true" class="drone-art">
            <defs>
              <linearGradient id={`${id}-body`} x1="0" y1="0" x2="1" y2="1"><stop stop-color="#66828d"/><stop offset=".4" stop-color="#253d4b"/><stop offset="1" stop-color="#101c2c"/></linearGradient>
              <radialGradient id={`${id}-rotor`}><stop stop-color="#70eee2" stop-opacity=".05"/><stop offset=".8" stop-color="#71efed" stop-opacity=".13"/><stop offset="1" stop-color="#71efed" stop-opacity=".28"/></radialGradient>
              <radialGradient id={`${id}-lens`}><stop stop-color="#fff"/><stop offset=".25" stop-color="#a3ffef"/><stop offset=".6" stop-color="#25caba"/><stop offset="1" stop-color="#084a61"/></radialGradient>
            </defs>
            <g class="drone-ground"><ellipse cx="120" cy="145" rx="57" ry="8" fill="#163e47" opacity=".12"/><ellipse cx="120" cy="144" rx="48" ry="10" fill="none" stroke="#3fcab7" stroke-width=".7" stroke-dasharray="18 7 3 7"/><ellipse cx="120" cy="144" rx="34" ry="6" fill="none" stroke="#3fcab7" stroke-width=".5" opacity=".5"/></g>
            <g class="drone-airframe">
              <path d="M101 72 71 45M139 72 169 45M100 90 46 96M140 90 194 96" fill="none" stroke="#122b3b" stroke-width="10" stroke-linecap="round"/>
              <path d="M101 69 71 42M139 69 169 42M100 87 46 93M140 87 194 93" fill="none" stroke="#6b8a93" stroke-width="4" stroke-linecap="round"/>
              {rotor(69,42)}{rotor(171,42)}
              <path d="m88 76 10 34 22 13 22-13 10-34-32-18Z" fill="#0b1b2b" stroke="#7fabb0" stroke-width=".8"/>
              <path d="m120 53 36 22-14 24-22 12-22-12-14-24Z" fill={`url(#${id}-body)`} stroke="#a6cdc9" stroke-width="1"/>
              <path d="m120 61 22 13-8 17-14 8-14-8-8-17Z" fill="#122a39" stroke="#44ccb9" stroke-width=".8"/>
              <path d="m111 77 9-6 9 6-9 6Z" fill="#8cffee" class="drone-core"/>
              <path d="m99 92 11 6m20 0 11-6" stroke="#78ffe6" stroke-width="2.5" stroke-linecap="round"/>
              <path d="m104 107-6 15m38-15 6 15m-51 1h14m30 0h14" stroke="#668e9a" stroke-width="3" stroke-linecap="round"/>
              <rect x="108" y="104" width="24" height="17" rx="7" fill="#112536" stroke="#8daeb5" stroke-width="1"/>
              <circle cx="120" cy="112" r="5.5" fill={`url(#${id}-lens)`}/><circle cx="118.5" cy="110.5" r="1.4" fill="white"/>
              {rotor(44,94)}{rotor(196,94)}
              <path d="M88 77 81 81m78 0-7-4" stroke="#b6fff0" stroke-width="2"/>
            </g>
          </svg>
        </button>
      </>}
    </aside></Teleport>
  },
})
