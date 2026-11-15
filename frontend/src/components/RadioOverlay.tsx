import { defineComponent, shallowRef, computed, watch } from 'vue';
import { watchLifecycle } from '../composables/lifecycle';
import { useLiveDark } from '../composables/liveTheme';
import * as THREE from 'three';
import { radioColor, radioMetrics, radioProbe, radioSurfaceRatio, type RadioMetric } from '../api/radioMetrics';
import { fillRssForDisplay } from '../api/radioDisplay';
import { probeAt, RadioProbePopup, type RadioProbe } from './RadioProbePopup';
import { parseRadioResult, radioSourceLabel, RADIO_LAYER_SCHEMA_VERSION } from '../api/radioResultData';
import { overlayFits, clippedCell } from '../api/radioOverlayGeometry';
import { clipSurfaceTriangle, planningReliefSpan, RADIO_SURFACE_LIFT_M, surfaceFaces, surfaceReliefSpan, type SurfaceRenderVertex } from '../api/radioSurfaceGeometry';
import { radioSliceGrid, RADIO_SLICE_LIFT_M } from '../api/radioSliceGrid';
export interface SceneRuntime {
    scene: THREE.Scene;
    camera: THREE.Camera;
    canvas: HTMLCanvasElement;
    invalidate: () => void;
}
export type RadioOverlayShape='slice'|'surface';
export const RadioOverlay = defineComponent((props: {
    runtime: SceneRuntime | null;
    value: unknown;
    width: number;
    length: number;
    surfaceOnly?: boolean;
    selectedMetric: RadioMetric;
    shape?: RadioOverlayShape;
    opacity?:number;
    planningBackdrop?:boolean;
    onProbe?: (point:RadioProbe|null)=>void;
}, { slots }) => {
    const dark=useLiveDark();
    const data=computed(()=>parseRadioResult(props.value));
    const surface=computed(()=>props.surfaceOnly||props.shape!=='slice');
    const metric=computed(()=>props.selectedMetric);
    const layer=computed(()=>data.value?.layers[0]);
    const displayRss=computed(()=>!props.planningBackdrop&&data.value?.radioLayerSchemaVersion===RADIO_LAYER_SCHEMA_VERSION&&layer.value
        ?fillRssForDisplay(layer.value.cellCenters,layer.value.rssDbm,data.value.gridResolutionM,radioMetrics.rssDbm.low):null);
    const probe=shallowRef<RadioProbe|null>(null);
    let currentMaterial:THREE.MeshBasicMaterial|undefined;
    function applyOpacity() {
        if(!currentMaterial)return;
        const opacity=props.opacity??1;
        currentMaterial.opacity=opacity;
        const transparent=!surface.value||opacity<1;
        if(currentMaterial.transparent!==transparent)currentMaterial.needsUpdate=true;
        currentMaterial.transparent=transparent;
        currentMaterial.depthWrite=surface.value&&!transparent;
        props.runtime?.invalidate();
    }
    watch(()=>props.opacity,applyOpacity);
    // Solver rounds grid counts up; edge cell centers can extend by half a cell.
    const compatible = computed(() => !!data.value && (props.surfaceOnly || overlayFits(data.value, props.width, props.length)));
    watchLifecycle(() => {
        const currentRuntime=props.runtime,currentData=data.value,currentLayer=layer.value;
        probe.value=null;
        props.onProbe?.(null);
        if (!currentRuntime || !currentData || !currentLayer?.[metric.value] || !compatible.value)
            return;
        const positions:number[]=[],colors:number[]=[],samples:number[]=[],color=new THREE.Color();
        const fillDisplay=metric.value==='rssDbm'&&displayRss.value!==null;
        const values=fillDisplay?displayRss.value!:currentLayer[metric.value]!;
        const slice=surface.value?null:radioSliceGrid(currentLayer.cellCenters,currentData.gridResolutionM,props.width,props.length);
        const geometry = new THREE.BufferGeometry();
        let texture:THREE.DataTexture|undefined;
        if(surface.value) {
            const base=props.surfaceOnly?0:currentLayer.heightM;
            const rise=(props.planningBackdrop?planningReliefSpan:surfaceReliefSpan)(props.width,props.length,currentData.gridResolutionM);
            const height=(i:number)=>base+RADIO_SURFACE_LIFT_M+rise*radioSurfaceRatio(metric.value,values[i]!);
            for(const face of surfaceFaces(currentLayer.cellCenters,values,currentData.gridResolutionM,metric.value==='communicationRisk',fillDisplay)) {
                const triangle=face.map(([x,y,i]):SurfaceRenderVertex=>{
                    color.setStyle(radioColor(metric.value,values[i]!,dark.value));
                    return [x,y,height(i),color.r,color.g,color.b,i];
                });
                for(const bounded of props.surfaceOnly?[triangle]:clipSurfaceTriangle(triangle,props.width,props.length)){
                    const [a,b,c]=bounded;
                    if(Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))<=1e-8)continue;
                    for(const [x,y,z,r,g,b,i] of bounded){positions.push(x,y,z);colors.push(r,g,b);samples.push(i);}
                }
            }
        } else if(slice) {
            // One continuous, single-pass plane avoids per-cell depth seams at
            // shallow viewing angles. Clip the plane in UV space, not by resampling.
            const rgba=new Uint8Array(slice.indices.length*4);
            let filterAtDistance=metric.value!=='communicationRisk';
            for(const [i,sample] of slice.indices.entries()){
                const value=values[sample];
                if(value==null){filterAtDistance=false;continue;}
                color.setStyle(radioColor(metric.value,value,dark.value)).convertLinearToSRGB();
                rgba.set([Math.round(color.r*255),Math.round(color.g*255),Math.round(color.b*255),255],i*4);
            }
            texture=new THREE.DataTexture(rgba,slice.cols,slice.rows);
            texture.colorSpace=THREE.SRGBColorSpace;
            // Suppress far-view shimmer without blending gaps or discrete risk levels.
            texture.magFilter=THREE.NearestFilter;
            texture.minFilter=filterAtDistance?THREE.LinearMipmapLinearFilter:THREE.NearestFilter;
            texture.generateMipmaps=filterAtDistance;
            texture.anisotropy=filterAtDistance?4:1;
            texture.needsUpdate=true;
            const {x0,y0,x1,y1}=slice,z=currentLayer.heightM+RADIO_SLICE_LIFT_M;
            const corners=[[x0,y0],[x1,y0],[x1,y1],[x0,y1]];
            geometry.setAttribute('position',new THREE.Float32BufferAttribute(corners.flatMap(([x,y])=>[x,y,z]),3));
            geometry.setAttribute('uv',new THREE.Float32BufferAttribute(corners.flatMap(([x,y])=>slice.uv(x,y)),2));
            geometry.setIndex([0,1,2,0,2,3]);
        } else
        currentLayer.cellCenters.forEach((p, i) => {
            const value = values[i];
            if (value == null)
                return;
            const cell = clippedCell(p, currentData.gridResolutionM, props.width, props.length);
            if (!cell)
                return;
            const [x0, y0, x1, y1] = cell, z = currentLayer.heightM+RADIO_SLICE_LIFT_M;
            color.setStyle(radioColor(metric.value,value,dark.value));
            positions.push(x0, y0, z, x1, y0, z, x1, y1, z, x0, y0, z, x1, y1, z, x0, y1, z);
            for (let j = 0; j < 6; j++)
                colors.push(color.r, color.g, color.b);
            samples.push(i,i,i,i,i,i);
        });
        if(!texture){
            geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
            geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        }
        geometry.computeBoundingSphere();
        // Buildings still occlude the layer; the flat layer never writes depth.
        const material = new THREE.MeshBasicMaterial({ map:texture??null,vertexColors:!texture,transparent:false,opacity:1,
            depthTest:true,depthWrite:true,side:THREE.DoubleSide,forceSinglePass:!surface.value||Boolean(props.planningBackdrop),alphaTest:texture ? .01 : 0,toneMapped:false });
        currentMaterial=material;applyOpacity();
        const mesh = new THREE.Mesh(geometry, material);
        // Draw the transparent planning backdrop before transparent routes, retaining building occlusion.
        if(props.planningBackdrop)mesh.renderOrder=-3;
        currentRuntime.scene.add(mesh);
        currentRuntime.invalidate();
        let down = [0, 0];
        const start = (e: PointerEvent) => { down = [e.clientX, e.clientY]; };
        const click = (e: PointerEvent) => {
            if (e.button !== 0 || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4)
                return;
            const rect = currentRuntime.canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
            ray.setFromCamera(new THREE.Vector2((e.clientX - rect.left) / rect.width * 2 - 1, -(e.clientY - rect.top) / rect.height * 2 + 1), currentRuntime.camera);
            const hits = ray.intersectObjects(currentRuntime.scene.children, false).filter(h => h.object.visible && h.object instanceof THREE.Mesh);
            if (hits[0]?.object !== mesh) {
                probe.value=null;
                props.onProbe?.(null);
                return;
            }
            const hit=hits[0], offset=(hit.faceIndex??-1)*3;
            if(offset<0)return;
            // Report the nearest real grid sample of the hit triangle, not a fabricated interpolated reading.
            let sample=slice?slice.sampleAt(hit.point.x,hit.point.y):samples[offset];
            if(!slice){
                let nearest=Infinity;
                for(let j=0;j<3;j++){
                    const i=samples[offset+j],p=currentLayer.cellCenters[i];
                    if(!p)continue;
                    const distance=(p[0]-hit.point.x)**2+(p[1]-hit.point.y)**2;
                    if(distance<nearest){nearest=distance;sample=i;}
                }
            }
            if(sample===undefined||values[sample]==null){
                probe.value=null;props.onProbe?.(null);return;
            }
            const p=currentLayer.cellCenters[sample];
            if (p) {
                const source=radioSourceLabel(currentLayer.sampleSource?.[sample]);
                probe.value=probeAt(e,currentRuntime.canvas,[radioProbe(metric.value,currentLayer[metric.value]?.[sample]),source].filter(Boolean).join(' · '),
                    `X ${p[0].toFixed(1)} m · Y ${p[1].toFixed(1)} m · 取样高度 ${currentLayer.heightM} m`);
                props.onProbe?.(probe.value);
            }
        };
        currentRuntime.canvas.addEventListener('pointerdown', start);
        currentRuntime.canvas.addEventListener('pointerup', click);
        return () => { currentRuntime.canvas.removeEventListener('pointerdown', start); currentRuntime.canvas.removeEventListener('pointerup', click); currentRuntime.scene.remove(mesh); geometry.dispose(); material.dispose(); texture?.dispose();currentMaterial=undefined;currentRuntime.invalidate(); };
    }, () => [props.runtime, data.value, layer.value, metric.value, props.width, props.length, compatible.value, surface.value,props.planningBackdrop,dark.value]);
    return () => {
        if (!data.value || !compatible.value)
            return <div class="scene-message" role="alert">无线结果格式或坐标与当前区域不匹配，未叠加。</div>;
        return probe.value && <RadioProbePopup point={probe.value} onDismiss={()=>{probe.value=null;props.onProbe?.(null);}}/>;
    };
}, { name: "RadioOverlay", props: ["runtime", "value", "width", "length", "surfaceOnly", "selectedMetric","shape","opacity","planningBackdrop","onProbe"], inheritAttrs: false });
