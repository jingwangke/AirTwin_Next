import { defineComponent, onMounted, onScopeDispose, shallowRef, Teleport, watch } from 'vue'

export interface RadioProbe {
    host: HTMLElement
    clientX: number
    clientY: number
    value: string
    coordinates?: string
}

export function probeAt(event: MouseEvent, canvas: HTMLCanvasElement, value: string, coordinates?: string): RadioProbe|null {
    const host=canvas.closest<HTMLElement>('.map-panel')
    return host ? {host,clientX:event.clientX,clientY:event.clientY,value,coordinates} : null
}

export const RadioProbePopup=defineComponent((props:{point:RadioProbe;onDismiss:()=>void})=>{
    const panel=shallowRef<HTMLElement|null>(null)
    const position=shallowRef<{left:string;top:string}>()
    const dismiss=()=>props.onDismiss()
    const key=(event:KeyboardEvent)=>{if(event.key==='Escape')dismiss()}
    function place() {
        if(!panel.value)return
        const {host,clientX,clientY}=props.point
        const bounds=host.getBoundingClientRect()
        const x=clientX-bounds.left-host.clientLeft,y=clientY-bounds.top-host.clientTop
        const gap=12, edge=6
        const {offsetWidth:w,offsetHeight:h}=panel.value
        const left=x+gap+w<=host.clientWidth-edge?x+gap:x-gap-w
        const top=y+gap+h<=host.clientHeight-edge?y+gap:y-gap-h
        position.value={
            left:Math.max(edge,Math.min(left,host.clientWidth-w-edge))+'px',
            top:Math.max(edge,Math.min(top,host.clientHeight-h-edge))+'px',
        }
    }
    onMounted(()=>{
        place()
        window.addEventListener('pointerdown',dismiss,true)
        window.addEventListener('scroll',dismiss,true)
        window.addEventListener('wheel',dismiss,true)
        window.addEventListener('resize',dismiss)
        window.addEventListener('keydown',key)
    })
    watch(()=>props.point,place,{flush:'post'})
    onScopeDispose(()=>{
        window.removeEventListener('pointerdown',dismiss,true)
        window.removeEventListener('scroll',dismiss,true)
        window.removeEventListener('wheel',dismiss,true)
        window.removeEventListener('resize',dismiss)
        window.removeEventListener('keydown',key)
    })
    return ()=><Teleport to={props.point.host}><div ref={panel} class="radio-probe-popup" role="status"
        style={position.value ?? {visibility:'hidden',left:0,top:0}}>
        <strong>{props.point.value}</strong>
        {props.point.coordinates&&<span>{props.point.coordinates}</span>}
    </div></Teleport>
},{props:['point','onDismiss']})
