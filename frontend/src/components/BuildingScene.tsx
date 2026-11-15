import { defineComponent, shallowRef, computed, watch } from 'vue';
import { Hand, MapPin, Radio, RotateCcw, X } from 'lucide-vue-next';
import { watchLifecycle } from '../composables/lifecycle';
import { useLiveDark } from '../composables/liveTheme';
import { useSceneBuildings } from '../composables/sceneBuildings';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Building, SceneDocument } from '../api/buildingGeometry';
import { RadioOverlay, type SceneRuntime, type RadioOverlayShape } from './RadioOverlay';
import type { RadioMetric } from '../api/radioMetrics';
import type { RadioProbe } from './RadioProbePopup';
import { MissionOverlay, type WaypointDetail } from './MissionOverlay';
import type { InspectionMission } from '../api/inspectionMission';
import { stationShortLabels } from '../api/mapLabelLayout';
import { renderMapLabels, type MapLabel } from './scene/MapLabels';
import { MapOrientation, updateMapOrientation } from './scene/MapOrientation';
import { radioDepthRange } from '../api/radioCameraDepth';
import { CAMPUS_BUILDING_HEIGHT_SCALE, campusCameraPose, createCampusBackdrop, scaleCampusBuildingHeight, type CampusViewMode } from './scene/CampusView';
import { bindCampusNavigation } from './scene/CampusNavigation';
import { hasGuangzhouContext, loadGuangzhouContext } from './scene/GuangzhouContext';
const BuildingScene = defineComponent((props: {
    project: string;
    document: SceneDocument;
    version: number;
    hideBuildings?:boolean;
    mission?: InspectionMission | null;
    fleetResult?: unknown;
    focusedAircraft?: string;
    onReplayTime?: (time:number)=>void;
    onReplan?: (time:number)=>void;
    radioView?: boolean;
    radioOverlay?: {value:unknown;metric:RadioMetric;shape:RadioOverlayShape;opacity?:number;planningBackdrop?:boolean;onProbe?:(point:RadioProbe|null)=>void};
    flightFraming?: {liftM:number;topM:number};
}, {slots}) => {
    const host = shallowRef<HTMLDivElement | null>(null);
    const dark=useLiveDark();
    let orientation:HTMLElement|null=null;
    const setOrientation=(el:HTMLElement|null)=>{orientation=el;runtime.value?.invalidate();};
    const missionView = computed(() => Boolean(props.mission || props.fleetResult));
    const viewMode=shallowRef<CampusViewMode>('overview');
    const panMode=shallowRef(false);
    const contextLoaded=shallowRef(false);
    let applyView:undefined|((mode:CampusViewMode)=>void);
    let applyDragMode:undefined|((pan:boolean)=>void);
    function selectView(mode:CampusViewMode) {
        viewMode.value=mode;
        applyView?.(mode);
    }
    function togglePanMode() {
        panMode.value=!panMode.value;
        applyDragMode?.(panMode.value);
    }
    const mapDetail = shallowRef<({kind:'station';short:string;name:string;height:number}|{kind:'waypoint';point:WaypointDetail})|null>(null);
    function openWaypoint(point:WaypointDetail) {
        const current=mapDetail.value;
        mapDetail.value=current?.kind==='waypoint'&&current.point.id===point.id&&current.point.uavId===point.uavId?null:{kind:'waypoint',point};
    }
    const renderError = shallowRef(''), setRenderError = (next: typeof renderError.value | ((previous: typeof renderError.value) => typeof renderError.value)) => { renderError.value = typeof next === "function" ? (next as (previous: typeof renderError.value) => typeof renderError.value)(renderError.value) : next; };
    const attempt = shallowRef(0), setAttempt = (next: typeof attempt.value | ((previous: typeof attempt.value) => typeof attempt.value)) => { attempt.value = typeof next === "function" ? (next as (previous: typeof attempt.value) => typeof attempt.value)(attempt.value) : next; };
    const runtime = shallowRef<SceneRuntime | null>(null), setRuntime = (next: typeof runtime.value | ((previous: typeof runtime.value) => typeof runtime.value)) => { runtime.value = typeof next === "function" ? (next as (previous: typeof runtime.value) => typeof runtime.value)(runtime.value) : next; };
    const mapLabels = new Set<MapLabel>();
    watch(dark,()=>runtime.value?.invalidate());
    watch(()=>props.hideBuildings,()=>runtime.value?.invalidate());
    watch(()=>props.radioOverlay,()=>runtime.value?.invalidate());
    watch(()=>props.flightFraming,()=>runtime.value?.invalidate());
    watch([()=>props.mission,()=>props.document,()=>props.fleetResult],()=>{mapDetail.value=null;runtime.value?.invalidate();});
    // Browse and fleet replay can share the same mounted canvas.
    watch(()=>props.fleetResult,()=>selectView('overview'));
    const geometry=useSceneBuildings(()=>props);
    watchLifecycle(() => {
        if (!host.value || geometry.isPending && props.document.buildingAssetId || geometry.isError)
            return;
        const element = host.value;
        let renderer: THREE.WebGLRenderer | undefined, controls: OrbitControls | undefined, observer: ResizeObserver | undefined, frame = 0, dirty = true;
        let stopNavigation:(()=>void)|undefined;
        const scene = new THREE.Scene(), disposables: Array<{
            dispose: () => void;
        }> = [], stations: {label:MapLabel;short:string;name:string}[] = [];
        const contextAbort=new AbortController();
        setRenderError('');
        try {
            renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
            renderer.autoClear=false;
            renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
            renderer.domElement.tabIndex = 0;
            element.appendChild(renderer.domElement);
            renderer.domElement.addEventListener('webglcontextlost', (event: any) => { event.preventDefault(); cancelAnimationFrame(frame); setRenderError('三维图形上下文已丢失，请点击重新加载。'); });
            const { widthM: w, lengthM: l } = props.document.bounds, span = Math.max(w, l, 1);
            const baseNear=.1,baseFar=span*30+40000;
            const camera = new THREE.PerspectiveCamera(50, 1, baseNear, baseFar);
            const contextScene=new THREE.Scene();
            const contextCamera=new THREE.PerspectiveCamera(50,1,5,24000);
            const city=scaleCampusBuildingHeight(new THREE.Group());
            contextScene.add(city);
            const direction=new THREE.Vector3();
            camera.up.set(0, 0, 1);
            controls = new OrbitControls(camera, renderer.domElement);
            const orbit=controls, canvas=renderer.domElement;
            stopNavigation=bindCampusNavigation(orbit,camera,canvas);
            applyDragMode=pan=>{
                orbit.mouseButtons.LEFT=pan?THREE.MOUSE.PAN:THREE.MOUSE.ROTATE;
                canvas.setAttribute('aria-label',pan?'建筑三维视图，左键平移，滚轮缩放':'建筑三维视图，左键旋转，Shift 加左键平移，滚轮缩放');
            };
            applyDragMode(panMode.value);
            controls.maxPolarAngle = Math.PI * .49;
            controls.minDistance = Math.max(1, span * .015);
            controls.maxDistance = span * 8 + 20000;
            controls.addEventListener('change', () => { dirty = true; });
            const ambient=new THREE.HemisphereLight(0xf1f6ff, 0x7c8783, 1.6);
            scene.add(ambient);
            const sun = new THREE.DirectionalLight(0xfff3e1, 1.9);
            sun.position.set(-span, -span * .6, span * 1.5);
            scene.add(sun);
            const backdrop=createCampusBackdrop(span);
            contextScene.add(backdrop.mesh);
            disposables.push(backdrop);
            contextScene.add(ambient.clone(),sun.clone());
            const geographicContext=!!geometry.data?.length&&hasGuangzhouContext(props.document.bounds);
            if(geographicContext)void loadGuangzhouContext(props.document.bounds,contextAbort.signal,part=>{
                disposables.push(part);
                city.add(new THREE.Mesh(part,backdrop.buildings));
                contextLoaded.value=true;
                dirty=true;
            }).catch(error=>{if(!contextAbort.signal.aborted)console.warn('Guangzhou context unavailable',error);});
            // Keep the real ground's depth behavior without rendering a rectangular slab.
            const groundGeometry = new THREE.PlaneGeometry(w, l), groundMaterial = new THREE.MeshBasicMaterial({ colorWrite:false, side: THREE.DoubleSide });
            disposables.push(groundGeometry, groundMaterial);
            const ground = new THREE.Mesh(groundGeometry, groundMaterial);
            ground.position.set(w / 2, l / 2, -.1);
            ground.renderOrder = -100;
            scene.add(ground);
            const parts: THREE.BufferGeometry[] = [];
            let buildingsMesh:THREE.Mesh|undefined;
            for (const building of geometry.data ?? [] as Building[]) {
                const shape = new THREE.Shape(building.rings[0].map(([x, y]) => new THREE.Vector2(x, y)));
                shape.holes = building.rings.slice(1).map(r => new THREE.Path(r.map(([x, y]) => new THREE.Vector2(x, y))));
                const part = new THREE.ExtrudeGeometry(shape, { depth: building.height, bevelEnabled: false, steps: 1, curveSegments: 1 });
                parts.push(part);
                disposables.push(part);
            }
            if (parts.length) {
                const merged = mergeGeometries(parts, false);
                if (!merged)
                    throw new Error('建筑网格合并失败');
                disposables.push(merged);
                buildingsMesh=scaleCampusBuildingHeight(new THREE.Mesh(merged,backdrop.buildings));
                scene.add(buildingsMesh);
            }
            const stationMaterial = new THREE.MeshBasicMaterial({ color: 0xb64c39 });
            disposables.push(stationMaterial);
            const shortLabels=stationShortLabels(props.document.baseStations.map(station=>station.name||''));
            props.document.baseStations.forEach((station, i) => {
                const position = new THREE.Vector3(station.xM, station.yM, station.heightM), ballGeometry = new THREE.SphereGeometry(Math.max(1.5, span * .003), 10, 8);
                disposables.push(ballGeometry);
                const ball = new THREE.Mesh(ballGeometry, stationMaterial);
                ball.position.copy(position);
                scene.add(ball);
                const label = window.document.createElement('button');
                label.type = 'button';
                label.className = 'station-label';
                const short=shortLabels[i],name=station.name||short;
                label.title = `${name} · 高度 ${station.heightM} m`;
                label.setAttribute('aria-label',`查看基站 ${name}`);
                label.hidden=true;
                label.onclick=()=>{const current=mapDetail.value;mapDetail.value=current?.kind==='station'&&current.short===short?null:{kind:'station',short,name,height:station.heightM};};
                element.appendChild(label);
                const entry={element:label,object:ball,priority:0,offsetY:8};
                stations.push({label:entry,short,name});
                mapLabels.add(entry);
            });
            const tallestBuilding = (geometry.data ?? []).reduce((top,b)=>Math.max(top,b.height),0) * CAMPUS_BUILDING_HEIGHT_SCALE;
            const tallest = Math.max(tallestBuilding, ...props.document.baseStations.map(s => s.heightM));
            let viewInitialized=false;
            const setCameraView = (mode:CampusViewMode) => {
                const resultTop=props.flightFraming ? Math.max(tallest,props.flightFraming.topM)
                    : props.radioView ? props.document.bounds.maxAltitudeM+span*.15
                    : missionView.value ? props.document.bounds.maxAltitudeM : tallest;
                const {target,position}=campusCameraPose(w,l,tallest,resultTop,camera.aspect,camera.fov,mode,geographicContext);
                const orbit=controls!;
                const damping=orbit.enableDamping;
                orbit.enableDamping=false;
                orbit.update(); // Flush pending motion before applying the exact preset.
                orbit.target.copy(target);
                camera.position.copy(position);
                orbit.update();
                orbit.enableDamping=damping;
                viewInitialized=true;
                dirty=true;
            };
            applyView=setCameraView;
            const resize = () => {
                const width = element.clientWidth, height = element.clientHeight;
                if (!width || !height)
                    return;
                camera.aspect = width / height;
                camera.updateProjectionMatrix();
                renderer!.setSize(width, height, false);
                if(!viewInitialized)setCameraView(viewMode.value);
                dirty = true;
            };
            observer = new ResizeObserver(resize);
            observer.observe(element);
            resize();
            let previousTheme:boolean|undefined;
            const draw = () => {
                frame = requestAnimationFrame(draw);
                controls!.update();
                if (!dirty)
                    return;
                dirty = false;
                if(previousTheme!==dark.value){
                    previousTheme=dark.value;
                    backdrop.setTheme(previousTheme);
                    stationMaterial.color.setHex(previousTheme?0xde9a83:0xb64c39);
                }
                // Avoid depth competition with the screen-expanded mission boundary.
                // Buildings still write depth and can occlude the boundary normally.
                groundMaterial.depthWrite = (props.mission?.boundary.length ?? 0) < 3;
                if(buildingsMesh)buildingsMesh.visible=!props.hideBuildings;
                const {near,far}=props.radioOverlay?radioDepthRange(camera.position,camera.getWorldDirection(direction),0,0,w,l,
                    Math.max(tallest,props.flightFraming?.topM??props.document.bounds.maxAltitudeM+span*.15)):{near:baseNear,far:baseFar};
                if(camera.near!==near||camera.far!==far){camera.near=near;camera.far=far;camera.updateProjectionMatrix();}
                backdrop.updateCamera(camera);
                contextCamera.position.copy(camera.position);
                contextCamera.quaternion.copy(camera.quaternion);
                if(contextCamera.aspect!==camera.aspect){contextCamera.aspect=camera.aspect;contextCamera.updateProjectionMatrix();}
                city.visible=!props.hideBuildings;
                renderer!.clear();
                renderer!.render(contextScene,contextCamera);
                // Share the view, not the depth buffer: distant tiles can't reduce
                // depth precision or intercept picks for any simulation overlay.
                renderer!.clearDepth();
                renderer!.render(scene, camera);
                updateMapOrientation(orientation,camera,controls!.target);
                for(const {label,short,name} of stations){
                    const text=short;
                    if(label.element.textContent!==text)label.element.textContent=text;
                }
                renderMapLabels(mapLabels,camera,element.clientWidth,element.clientHeight);
            };
            draw();
            setRuntime({ scene, camera, canvas: renderer.domElement, invalidate: () => { dirty = true; } });
        }
        catch (error) {
            setRenderError(error instanceof Error ? error.message : '三维渲染初始化失败');
        }
        return () => { contextAbort.abort(); contextLoaded.value=false; applyView=undefined; applyDragMode=undefined; setRuntime(null); cancelAnimationFrame(frame); observer?.disconnect(); stopNavigation?.(); controls?.dispose(); disposables.forEach(d => d.dispose()); renderer?.dispose(); renderer?.domElement.remove(); stations.forEach(({label})=>{mapLabels.delete(label);label.element.remove();}); };
    }, () => [props.document, geometry.data, geometry.isPending, geometry.isError, attempt.value]);
    const error = computed(() => geometry.error || renderError.value);
    return () => {
        const detail=mapDetail.value;
        return <div class="building-scene"><div class="building-map-stage"><div class="building-canvas" data-drag-mode={panMode.value?'pan':'rotate'} ref={host}/>
    {runtime.value&&!error.value&&<MapOrientation onMount={setOrientation}/>}
    {contextLoaded.value&&!props.hideBuildings&&<a class="campus-context-credit"
      href="https://github.com/zhu-xlab/GlobalBuildingAtlas" target="_blank" rel="noopener noreferrer"
      title="GlobalBuildingAtlas（Zhu 等）；截取五山周边，仅用于背景展示">城市背景：GlobalBuildingAtlas · CC BY-NC 4.0 / ODbL</a>}
    {((runtime.value&&!error.value)||slots.tools)&&<div class="campus-map-tools">
    {runtime.value&&!error.value&&<div class="campus-view-controls" role="group" aria-label="三维场景视角与操作">
      <button type="button" class="btn secondary" aria-pressed={viewMode.value==='overview'} onClick={()=>selectView('overview')}>总览</button>
      <button type="button" class="btn secondary" aria-pressed={viewMode.value==='perspective'} onClick={()=>selectView('perspective')}>近景</button>
      <button type="button" class="btn secondary campus-view-tool" aria-pressed={panMode.value} title={panMode.value?'恢复左键旋转':'启用左键平移（也可按住 Shift 拖动）'} aria-label="左键平移" onClick={togglePanMode}><Hand size={15} aria-hidden="true"/></button>
      <button type="button" class="btn secondary campus-view-tool" title="重置视角" aria-label="重置视角" onClick={()=>applyView?.(viewMode.value)}><RotateCcw size={15}/></button>
    </div>}
    {slots.tools?.()}
    </div>}
    {runtime.value&&props.radioOverlay&&<RadioOverlay runtime={runtime.value} value={props.radioOverlay.value} selectedMetric={props.radioOverlay.metric}
      shape={props.radioOverlay.shape} opacity={props.radioOverlay.opacity} planningBackdrop={props.radioOverlay.planningBackdrop}
      width={props.document.bounds.widthM} length={props.document.bounds.lengthM} onProbe={props.radioOverlay.onProbe}/>}
    {geometry.isPending && props.document.buildingAssetId && <div class="scene-message" role="status">正在读取建筑并生成三维模型…</div>}
    {error.value && <div class="scene-message" role="alert"><p>{error.value instanceof Error ? error.value.message : error.value}</p><button class="btn secondary" onClick={() => {
                    setAttempt(n => n + 1);
                    if (props.document.buildingAssetId)
                        void geometry.refetch();
                }}>重新加载</button></div>}
    {geometry.data?.length === 0 && <div class="scene-message">建筑文件没有可显示的建筑轮廓。</div>}
    {!props.document.buildingAssetId && <div class="scene-message">此区域尚未关联建筑文件。</div>}
    {detail&&<section class="map-feature-detail" aria-label={detail.kind==='station'?'基站详情':'巡检点详情'}>
      <header>{detail.kind==='station'?<Radio size={14}/>:<MapPin size={14}/>}
        <strong>{detail.kind==='station'?detail.short:detail.point.id}</strong>
        <span>{detail.kind==='station'?'基站':'巡检点'}</span>
        <button type="button" aria-label="关闭地图详情" onClick={()=>{mapDetail.value=null;}}><X size={15}/></button>
      </header>
      {detail.kind==='station'?<><p>{detail.name}</p><dl><dt>高度</dt><dd>{detail.height} m</dd></dl></>:<dl>
        <dt>所属无人机</dt><dd>{detail.point.uavId??'待分配'}</dd>
        <dt>X / Y / 高度</dt><dd>{detail.point.position.map(v=>v.toFixed(1)).join(' / ')} m</dd>
        <dt>计划停留</dt><dd>{detail.point.dwellSeconds.toFixed(1)} s</dd>
        {detail.point.timing&&<><dt>计划到达</dt><dd>{detail.point.timing.arrival.toFixed(1)} s</dd>
          <dt>计划离开</dt><dd>{detail.point.timing.departure.toFixed(1)} s</dd></>}
      </dl>}
    </section>}
    </div>
    {missionView.value && <MissionOverlay runtime={runtime.value} mapLabels={mapLabels} mission={props.mission} result={props.fleetResult} focusedId={props.focusedAircraft} trackLiftM={props.flightFraming?.liftM} onTime={props.onReplayTime} onReplan={props.onReplan} onWaypoint={openWaypoint}/>}
  </div>;
    };
}, { name: "BuildingScene", props: ["project", "document", "version", "hideBuildings", "radioView", "radioOverlay", "flightFraming", "mission", "fleetResult", "focusedAircraft", "onReplayTime", "onReplan"], inheritAttrs: false });
export default BuildingScene;
