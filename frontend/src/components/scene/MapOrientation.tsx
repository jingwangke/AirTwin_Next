import { defineComponent } from 'vue'
import type { Vector3, PerspectiveCamera } from 'three'

export function scaleDistance(meters: number) {
    const base=10**Math.floor(Math.log10(meters))
    return (meters>=5*base?5:meters>=2*base?2:1)*base
}

export const formatScale=(meters:number)=>meters>=1000?`${meters/1000} km`:`${meters} m`

export function updateMapOrientation(element:HTMLElement|null,camera:PerspectiveCamera,target:Vector3) {
    if (!element) return
    const direction=target.clone().sub(camera.position)
    const azimuth=Math.atan2(direction.x,direction.y)
    element.style.setProperty('--north-angle',`${-azimuth}rad`)
}

export const MapOrientation=defineComponent((props:{onMount:(el:HTMLElement|null)=>void})=>()=>(
    <div class="map-orientation" ref={el=>props.onMount(el as HTMLElement|null)}>
        <span class="map-north" title="北向" aria-label="北向">▲<b>N</b></span>
    </div>
),{props:['onMount']})
