import { defineComponent, shallowRef, onMounted, defineAsyncComponent, Teleport } from 'vue'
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
    const collapsed=shallowRef(false)
    const dark=useLiveDark()
    function toggle(){
      collapsed.value=!collapsed.value
      try{localStorage.setItem(storageKey,JSON.stringify({collapsed:collapsed.value}))}catch{/* Storage may be disabled. */}
    }
    onMounted(()=>{
      try{
        const raw=JSON.parse(localStorage.getItem(storageKey)??'null')
        collapsed.value=raw?.collapsed===true
        // Historical drag coordinates must not move the companion away from its corner.
      }catch{/* Ignore old or invalid layout data. */}
    })
    return()=> <Teleport to="body"><aside class={['airtwin-drone',collapsed.value&&'is-docked']} hidden={props.assistantOpen}
      style={{'--bg-base':dark.value?'#17232a':'#ffffff','--color-base':dark.value?'#e1ece8':'#21423e','--color-muted':dark.value?'#a4b8b3':'#647b79','--border-base':dark.value?'#39504f':'#cfded8'}} aria-label="无人机助手">
      {collapsed.value?<button type="button" class="drone-docked" onClick={toggle} aria-label="展开无人机助手" title="展开无人机助手"><Bot size={19}/><span>AI</span></button>:<>
        <div class="drone-utilities"><button type="button" onClick={toggle} aria-label="收起无人机助手" title="收起"><ChevronDown size={13}/></button></div>
        <button type="button" class="drone-launch" aria-label="点击无人机打开 AI 助手" aria-haspopup="dialog" onClick={()=>emit('open')}>
          <DroneModel active={!props.assistantOpen&&!collapsed.value}/>
        </button>
      </>}
    </aside></Teleport>
  },
})
