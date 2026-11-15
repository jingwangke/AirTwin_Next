import { computed, defineComponent, shallowRef, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { watchLifecycle } from '../composables/lifecycle'
import { useLiveDark } from '../composables/liveTheme'
import { RadioOverlay, type SceneRuntime } from './RadioOverlay'
import { RADIO_LAYER_SCHEMA_VERSION, type Layer } from '../api/radioResultData'
import type { RadioMetric } from '../api/radioMetrics'
import { MapOrientation, updateMapOrientation } from './scene/MapOrientation'
import type { RadioProbe } from './RadioProbePopup'
import { RotateCcw } from 'lucide-vue-next'
import { radioDepthRange } from '../api/radioCameraDepth'

export default defineComponent((props:{layer:Layer; grid:number; metric:RadioMetric; x:number; y:number; width:number; length:number;radioLayerSchemaVersion?:number;onProbe?:(point:RadioProbe|null)=>void})=>{
    const host=shallowRef<HTMLDivElement|null>(null)
    const runtime=shallowRef<SceneRuntime|null>(null)
    const dark=useLiveDark()
    let resetView:undefined|(()=>void)
    let orientation:HTMLElement|null=null
    const setOrientation=(el:HTMLElement|null)=>{orientation=el;runtime.value?.invalidate()}
    watch(dark,()=>runtime.value?.invalidate())
    const error=shallowRef('')
    const data=computed(()=>({layers:[props.layer],gridResolutionM:props.grid,radioLayerSchemaVersion:props.radioLayerSchemaVersion}))
    const hasSamples=computed(()=>props.metric==='rssDbm'&&props.radioLayerSchemaVersion===RADIO_LAYER_SCHEMA_VERSION ||
        (props.layer[props.metric]?.some(v=>v!==null)??false))
    watchLifecycle(()=>{
        const element=host.value
        if(!element)return
        error.value=''
        let renderer:THREE.WebGLRenderer|undefined,controls:OrbitControls|undefined,observer:ResizeObserver|undefined
        let frame=0,dirty=true
        const scene=new THREE.Scene()
        const span=Math.max(props.width,props.length,1), x=props.x+props.width/2,y=props.y+props.length/2
        const grid=new THREE.GridHelper(span,12,0x98aaa4,0xc9d4d0)
        grid.rotation.x=Math.PI/2
        grid.position.set(x,y,-.05)
        scene.add(grid)
        const lost=(event:Event)=>{event.preventDefault();cancelAnimationFrame(frame);error.value='三维渲染已中断，可切回二维热力图。'}
        try {
            renderer=new THREE.WebGLRenderer({antialias:true})
            renderer.setPixelRatio(Math.min(devicePixelRatio,2))
            const canvas=renderer.domElement
            canvas.setAttribute('aria-label','无线指标三维曲面，可旋转及缩放')
            canvas.addEventListener('webglcontextlost',lost)
            element.appendChild(canvas)
            const camera=new THREE.PerspectiveCamera(45,1,Math.max(.01,span*.0001),span*30)
            const direction=new THREE.Vector3()
            camera.up.set(0,0,1)
            controls=new OrbitControls(camera,canvas)
            controls.enableDamping=true
            controls.maxPolarAngle=Math.PI*.49
            controls.minDistance=span*.03
            controls.maxDistance=span*8
            controls.addEventListener('change',()=>{dirty=true})
            controls.target.set(x,y,span*.07)
            camera.position.set(x+span*.85,y-span*1.0,span*.95)
            controls.update()
            controls.saveState()
            resetView=()=>{controls?.reset();dirty=true}
            const resize=()=>{
                if(!element.clientWidth||!element.clientHeight)return
                camera.aspect=element.clientWidth/element.clientHeight
                camera.updateProjectionMatrix()
                renderer!.setSize(element.clientWidth,element.clientHeight,false)
                dirty=true
            }
            observer=new ResizeObserver(resize)
            observer.observe(element)
            resize()
            const draw=()=>{
                frame=requestAnimationFrame(draw)
                controls!.update()
                if(dirty){
                    dirty=false
                    renderer!.setClearColor(dark.value?0x1c232a:0xe9edf0)
                    grid.material.color.setHex(dark.value?0x748682:0xffffff)
                    // GridHelper is square even for a non-square radio layer.
                    const {near,far}=radioDepthRange(camera.position,camera.getWorldDirection(direction),x-span/2,y-span/2,span,span,span*.15)
                    if(camera.near!==near||camera.far!==far){camera.near=near;camera.far=far;camera.updateProjectionMatrix()}
                    renderer!.render(scene,camera)
                    updateMapOrientation(orientation,camera,controls!.target)
                }
            }
            draw()
            runtime.value={scene,camera,canvas,invalidate:()=>{dirty=true}}
        } catch {error.value='无法启动三维渲染，可切回二维热力图。'}
        return ()=>{
            runtime.value=null
            cancelAnimationFrame(frame);observer?.disconnect();controls?.dispose()
            grid.geometry.dispose();grid.material.dispose()
            renderer?.domElement.removeEventListener('webglcontextlost',lost)
            renderer?.domElement.remove();renderer?.dispose()
        }
    },()=>[props.x,props.y,props.width,props.length])
    return ()=> <div class="radio-surface-view">
        <div ref={host} class="building-canvas"/>
        {runtime.value&&!error.value&&<MapOrientation onMount={setOrientation}/>}
        {runtime.value&&!error.value&&<button type="button" class="btn secondary map-reset-view" title="重置视角" aria-label="重置视角" onClick={()=>resetView?.()}><RotateCcw size={15}/></button>}
        {error.value?<div class="scene-message" role="alert">{error.value}</div>:hasSamples.value
            ? <RadioOverlay runtime={runtime.value} value={data.value} width={props.width} length={props.length} surfaceOnly selectedMetric={props.metric} onProbe={props.onProbe}/>
            : <div class="scene-message" role="status">当前指标没有可绘制的样本。</div>}
    </div>
},{props:['layer','grid','metric','x','y','width','length','radioLayerSchemaVersion','onProbe']})
