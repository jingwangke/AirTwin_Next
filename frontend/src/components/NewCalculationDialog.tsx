import { computed, defineComponent, onMounted, reactive, shallowRef, watch } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { X } from 'lucide-vue-next'
import { pid, spring, type Job, type Scene } from '../api/spring'
import type { SceneDocument } from '../api/buildingGeometry'
import type { InspectionMission } from '../api/inspectionMission'
import { QuickRadio } from './QuickRadio'
import { TaskSetup } from './TaskSetup'

export const calculationKinds = [
  {value:'RADIO_MAP',label:'无线覆盖分析'},
  {value:'FLEET_PLAN',label:'多机航迹规划'},
  {value:'VALIDATE_SCENE',label:'区域数据校验'},
] as const
export type CalculationKind=typeof calculationKinds[number]['value']

export const NewCalculationDialog=defineComponent((props:{
  project:string;scene:string;version:number;regionName:string;onClose:()=>void;
  suspended?:boolean;scenes:readonly Scene[];scenesLoading?:boolean;scenesError?:unknown;onReloadScenes:()=>void;
  kind:CalculationKind|'';onKindChange:(kind:CalculationKind|'')=>void;
  onSelectRegion:(id:string)=>void;onImportRegion:()=>void;
  onPreview:(mission:InspectionMission|null)=>void;onSubmitted:(job:Job,height?:number)=>void;
})=>{
  const dialog=shallowRef<HTMLDialogElement|null>(null)
  const kind=computed(()=>props.kind)
  const position=shallowRef<{left:number;top:number}|null>(null)
  const snapshot=reactive(useQuery(computed(()=>({
    queryKey:['live-scene',props.project,props.scene,props.version],enabled:!!props.scene&&props.version>0,
    queryFn:({signal}:{signal:AbortSignal})=>spring<{version:number;document:SceneDocument}>(`${pid(props.project)}/scenes/${encodeURIComponent(props.scene)}?version=${props.version}`,{signal}),
    retry:false,staleTime:Infinity,
  }))))
  const document=computed(()=>props.scene&&snapshot.data?.version===props.version?snapshot.data.document:undefined)
  const noStations=computed(()=>document.value?.baseStations.length===0)
  onMounted(()=>{if(!props.suspended)dialog.value?.showModal()})
  // Keep parameter editors mounted while the map is being imported. Cancelling
  // import resumes the same draft; choosing a new scene intentionally rekeys them.
  watch(()=>props.suspended,suspended=>{
    if(!dialog.value)return;
    if(suspended)dialog.value.close();else if(!dialog.value.open)dialog.value.showModal();
  })
  function close() {
    dialog.value?.close()
    props.onClose()
  }
  function drag(e:PointerEvent) {
    if(e.button!==0||(e.target as HTMLElement).closest('button')||!dialog.value)return
    const target=e.currentTarget as HTMLElement,rect=dialog.value.getBoundingClientRect(),dx=e.clientX-rect.left,dy=e.clientY-rect.top
    target.setPointerCapture(e.pointerId)
    const move=(p:PointerEvent)=>{position.value={left:Math.max(8,Math.min(innerWidth-rect.width-8,p.clientX-dx)),top:Math.max(8,Math.min(innerHeight-rect.height-8,p.clientY-dy))}}
    target.addEventListener('pointermove',move)
    target.addEventListener('lostpointercapture',()=>target.removeEventListener('pointermove',move),{once:true})
  }
  return ()=><dialog ref={dialog} class="app-dialog new-calculation-dialog" aria-labelledby="new-calculation-title"
    style={position.value?{left:`min(${position.value.left}px, max(24px, 100vw - 568px))`,
      top:`min(${position.value.top}px, 50dvh)`,margin:0,right:'auto',bottom:'auto',
      maxHeight:`calc(100dvh - min(${position.value.top}px, 50dvh) - 8px)`}:undefined}
    onCancel={(e:Event)=>{e.preventDefault();close()}}>
    <header onPointerdown={drag}><h2 id="new-calculation-title">新建计算</h2><button type="button" aria-label="关闭新建计算" onClick={close}><X size={18}/></button></header>
    <div class="new-calculation-body">
      <section class="new-calculation-scene" aria-label="本次计算的仿真区域">
        <label>仿真区域<select aria-label="本次计算仿真区域" value={props.scene} disabled={props.scenesLoading} onChange={(e:Event)=>props.onSelectRegion((e.target as HTMLSelectElement).value)}>
          <option value="">选择仿真区域</option>
          {props.scenes.map(scene=><option key={scene.id} value={scene.id}>{scene.name} · v{scene.current_version}</option>)}
        </select></label>
        {props.scene&&<p class="new-calculation-region">{props.regionName} · v{props.version}</p>}
        {props.scenesError&&<p class="live-error" role="alert">区域列表加载失败。 <button type="button" onClick={props.onReloadScenes}>重试</button></p>}
        {!props.scenesLoading&&!props.scenesError&&!props.scenes.length&&<p>暂无仿真区域，请先导入地图或框选新区域。</p>}
        <button type="button" class="btn secondary new-calculation-import" onClick={props.onImportRegion}>导入地图 / 框选新区域</button>
      </section>
      <label>任务类型<select aria-label="新建计算任务类型" value={kind.value} disabled={!props.scene} onChange={(e:Event)=>props.onKindChange((e.target as HTMLSelectElement).value as CalculationKind|'')}>
        <option value="" disabled>选择任务类型</option>
        {calculationKinds.map(choice=><option key={choice.value} value={choice.value} disabled={noStations.value&&choice.value!=='VALIDATE_SCENE'}>{choice.label}</option>)}
      </select></label>
      {noStations.value&&<p>当前区域未配置基站。可进行区域数据校验；无线覆盖与多机航迹规划需先在「场景数据」导入基站。</p>}
      {props.scene&&kind.value&&snapshot.isPending&&<p role="status">正在加载区域数据…</p>}
      {kind.value&&(snapshot.isError||snapshot.isSuccess&&!document.value)&&<p class="live-error" role="alert">区域数据加载失败。 <button type="button" onClick={()=>void snapshot.refetch()}>重试</button></p>}
      {kind.value&&document.value&&(!noStations.value||kind.value==='VALIDATE_SCENE')&&<div class="new-calculation-parameters">
        {kind.value==='RADIO_MAP'
          ? <QuickRadio key={`${props.scene}/${props.version}/${kind.value}`} project={props.project} scene={props.scene} version={props.version} document={document.value} onOpen={props.onSubmitted}/>
          : <TaskSetup key={`${props.scene}/${props.version}/${kind.value}`} project={props.project} scene={props.scene} version={props.version} document={document.value} kind={kind.value}
              onPreview={props.onPreview} onSubmitted={props.onSubmitted}/>}
      </div>}
    </div>
    <footer><button type="button" class="btn secondary" data-cancel onClick={close}>取消</button></footer>
  </dialog>
},{props:['project','scene','version','regionName','suspended','scenes','scenesLoading','scenesError','onReloadScenes','kind','onKindChange','onSelectRegion','onImportRegion','onClose','onPreview','onSubmitted']})
