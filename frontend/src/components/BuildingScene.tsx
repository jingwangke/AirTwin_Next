import { defineComponent, shallowRef, computed, watch } from 'vue';
import { Hand, MapPin, Radio, RotateCcw, X } from 'lucide-vue-next';
import { watchLifecycle } from '../composables/lifecycle';
import { useLiveDark } from '../composables/liveTheme';
import { useSceneBuildings } from '../composables/sceneBuildings';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { SceneDocument } from '../api/buildingGeometry';
import { RadioOverlay, type SceneRuntime, type RadioOverlayShape } from './RadioOverlay';
import type { RadioMetric } from '../api/radioMetrics';
import type { RadioProbe } from './RadioProbePopup';
import { MissionOverlay, type WaypointDetail } from './MissionOverlay';
import type { InspectionMission } from '../api/inspectionMission';
import { stationShortLabels } from '../api/mapLabelLayout';
import { renderMapLabels, type MapLabel } from './scene/MapLabels';
import { MapOrientation, updateMapOrientation } from './scene/MapOrientation';
import { radioDepthRange } from '../api/radioCameraDepth';
import { CAMPUS_BUILDING_HEIGHT_SCALE, campusCameraPose, citySelectionCameraPose, createCampusBackdrop, createCampusGroundGrid, scaleCampusBuildingHeight, type CampusViewMode } from './scene/CampusView';
import { bindCampusNavigation } from './scene/CampusNavigation';
import { createStationTowers, type StationTower } from './scene/StationTower';
import { hasGuangzhouContext, loadGuangzhouContext } from './scene/GuangzhouContext';
import type { CityMap } from '../api/cityMapArchive';
import { CITY_MAP_BOUNDS, METERS_PER_DEGREE, type GeographicBounds } from '../api/cityMapRegion';
import type { StationDraftMarker, StationGroundPoint } from '../api/sceneStationEdit';
export type LocalRegionBoundary={westM:number;southM:number;eastM:number;northM:number};
const BuildingScene = defineComponent((props: {
    project: string;
    document: SceneDocument;
    version: number;
    cityPreviewMap?:CityMap;
    focusBounds?:LocalRegionBoundary;
    viewReset?:number;
    onBrowseScene?:()=>void;
    regionBoundary?:LocalRegionBoundary|true;
    pickingRegion?:boolean;
    onRegionDraw?:(range:GeographicBounds)=>void;
    onRegionCancel?:()=>void;
    pickingStation?:boolean;
    onStationPlace?:(point:StationGroundPoint)=>void;
    onStationCancel?:()=>void;
    onStationSelect?:(id:string)=>void;
    onStationFocus?:(id:string)=>void;
    stationDrafts?:readonly StationDraftMarker[];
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
    const stationLabelsVisible=shallowRef(true), sectorDirectionsVisible=shallowRef(true), groundGridVisible=shallowRef(true);
    const contextLoaded=shallowRef(false);
    let applyView:undefined|((mode:CampusViewMode)=>void);
    let applyDragMode:undefined|((pan:boolean)=>void);
    let applyPickingMode:undefined|((active:boolean)=>void);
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
    const regionBoundary=computed(()=>{
        const {widthM,lengthM}=props.document.bounds;
        return props.regionBoundary===true?{westM:0,southM:0,eastM:widthM,northM:lengthM}:props.regionBoundary;
    });
    watchLifecycle(()=>{
        const rt=runtime.value, bounds=regionBoundary.value;
        if(!rt||!bounds)return;
        const {westM:x0,southM:y0,eastM:x1,northM:y1}=bounds;
        // Keep the outline in world coordinates while its width stays in screen pixels.
        const z=.6;
        const geometry=new LineGeometry().setPositions([x0,y0,z,x1,y0,z,x1,y1,z,x0,y1,z,x0,y0,z]);
        const casing=new LineMaterial({linewidth:4,transparent:true,opacity:.8,depthWrite:false,depthTest:false});
        const stroke=new LineMaterial({linewidth:2,transparent:true,opacity:.95,depthWrite:false,depthTest:false});
        const stopTheme=watch(dark,night=>{
            casing.color.setHex(night?0x0f172a:0xf8fafc);
            stroke.color.setHex(night?0x38bdf8:0x0284c7);
            rt.invalidate();
        },{immediate:true});
        const edge=new THREE.Group();edge.name='simulation-region-boundary';
        const outer=new Line2(geometry,casing),inner=new Line2(geometry,stroke);
        outer.renderOrder=3;inner.renderOrder=4;
        edge.add(outer,inner);rt.scene.add(edge);rt.invalidate();
        const disposables=[geometry,casing,stroke];
        return ()=>{stopTheme();edge.removeFromParent();disposables.forEach(resource=>resource.dispose());rt.invalidate();};
    },()=>[runtime.value,regionBoundary.value]);
    const outline=shallowRef('');
    let dragStart:{id:number;point:THREE.Vector3}|null=null;
    const ray=new THREE.Raycaster(), groundPlane=new THREE.Plane(new THREE.Vector3(0,0,1),0);
    function clearRegionDrag(){dragStart=null;outline.value='';}
    watch(()=>props.pickingRegion,active=>{clearRegionDrag();applyPickingMode?.(!!active);if(active&&props.cityPreviewMap)selectView('overview');});
    watch(()=>props.focusBounds,()=>{if(props.cityPreviewMap)selectView('overview');});
    watch(()=>props.viewReset,()=>{if(props.cityPreviewMap)selectView('overview');});
    function pointerNdc(e:PointerEvent,canvas:HTMLCanvasElement) {
        const rect=canvas.getBoundingClientRect();
        if(!rect.width||!rect.height)return null;
        return new THREE.Vector2((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2);
    }
    function groundPoint(e:PointerEvent,clamp=true) {
        const live=runtime.value;
        if(!live)return null;
        const ndc=pointerNdc(e,live.canvas);
        if(!ndc)return null;
        live.camera.updateMatrixWorld();
        ray.setFromCamera(ndc,live.camera);
        const hit=ray.ray.intersectPlane(groundPlane,new THREE.Vector3());
        const {widthM,lengthM}=props.document.bounds;
        if(hit&&clamp){hit.x=THREE.MathUtils.clamp(hit.x,0,widthM);hit.y=THREE.MathUtils.clamp(hit.y,0,lengthM);}
        if(hit&&!clamp&&(hit.x<0||hit.y<0||hit.x>widthM||hit.y>lengthM))return null;
        return hit;
    }
    function beginRegionDrag(e:PointerEvent) {
        if(e.button!==0||!e.isPrimary)return;
        e.preventDefault();e.stopPropagation();
        const hit=groundPoint(e);
        if(!hit)return;
        const target=e.currentTarget as HTMLElement;
        target.focus({preventScroll:true});
        target.setPointerCapture(e.pointerId);
        dragStart={id:e.pointerId,point:hit};
    }
    function moveRegionDrag(e:PointerEvent) {
        if(dragStart?.id!==e.pointerId||!runtime.value)return;
        const point=groundPoint(e), a=dragStart.point;
        if(!point)return;
        outline.value=[[a.x,a.y],[point.x,a.y],[point.x,point.y],[a.x,point.y]].map(([x,y])=>{
            const p=new THREE.Vector3(x,y,0).project(runtime.value!.camera);
            return ((p.x+1)*50)+','+((1-p.y)*50);
        }).join(' ');
    }
    function endRegionDrag(e:PointerEvent) {
        if(dragStart?.id!==e.pointerId)return;
        const point=groundPoint(e), a=dragStart.point;
        clearRegionDrag();
        if(!point||Math.abs(a.x-point.x)<10||Math.abs(a.y-point.y)<10)return;
        const b=props.document.bounds, scale=METERS_PER_DEGREE*Math.cos(b.originLatitude*Math.PI/180);
        props.onRegionDraw?.({
            west:b.originLongitude+Math.min(a.x,point.x)/scale,east:b.originLongitude+Math.max(a.x,point.x)/scale,
            south:b.originLatitude+Math.min(a.y,point.y)/METERS_PER_DEGREE,north:b.originLatitude+Math.max(a.y,point.y)/METERS_PER_DEGREE,
        });
    }
    type Tap={id:number;x:number;y:number};
    const tapAt=(e:PointerEvent):Tap=>({id:e.pointerId,x:e.clientX,y:e.clientY});
    const isTap=(tap:Tap|null,e:PointerEvent)=>tap?.id===e.pointerId&&Math.hypot(tap.x-e.clientX,tap.y-e.clientY)<=5;
    let placingTap:Tap|null=null;
    const cancelPlacementTap=()=>{placingTap=null;};
    watch(()=>props.pickingStation,active=>{cancelPlacementTap();if(active)mapDetail.value=null;});
    function beginPlacement(e:PointerEvent) {
        if(e.button!==0||!e.isPrimary)return;
        placingTap=tapAt(e);
        const target=e.currentTarget as HTMLElement;
        target.focus({preventScroll:true});
        target.setPointerCapture(e.pointerId);
    }
    function placeStation(e:PointerEvent) {
        const tapped=isTap(placingTap,e);
        cancelPlacementTap();
        if(!tapped)return;
        const hit=groundPoint(e,false);
        if(hit)props.onStationPlace?.({xM:hit.x,yM:hit.y});
    }
    const mapLabels = new Set<MapLabel>();
    watch(dark,()=>runtime.value?.invalidate());
    watch([stationLabelsVisible,sectorDirectionsVisible,groundGridVisible],()=>runtime.value?.invalidate());
    watch(()=>props.hideBuildings,()=>runtime.value?.invalidate());
    watch(()=>props.radioOverlay,()=>runtime.value?.invalidate());
    watch(()=>props.flightFraming,()=>runtime.value?.invalidate());
    watch([()=>props.stationDrafts,()=>props.onStationSelect],()=>runtime.value?.invalidate());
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
        }> = [];
        const stations: (StationTower&{id:string;label:MapLabel;name:string})[] = [];
        const contextAbort=new AbortController();
        const stationEvents=new AbortController();
        const draftPins=new Map<string,MapLabel>();
        const clearDraft=(id:string,label:MapLabel)=>{
            label.object.removeFromParent();label.element.remove();mapLabels.delete(label);draftPins.delete(id);
        };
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
            const contextCamera=new THREE.PerspectiveCamera(50,1,5,props.cityPreviewMap?Math.max(24000,span*4):24000);
            const city=scaleCampusBuildingHeight(new THREE.Group());
            contextScene.add(city);
            const direction=new THREE.Vector3();
            camera.up.set(0, 0, 1);
            controls = new OrbitControls(camera, renderer.domElement);
            const orbit=controls, canvas=renderer.domElement;
            applyPickingMode=active=>{orbit.enabled=!active;};
            applyPickingMode(!!props.pickingRegion);
            stopNavigation=bindCampusNavigation(orbit,camera,canvas);
            applyDragMode=pan=>{
                orbit.mouseButtons.LEFT=pan?THREE.MOUSE.PAN:THREE.MOUSE.ROTATE;
                canvas.setAttribute('aria-label',pan?'建筑三维视图，左键平移，滚轮缩放':'建筑三维视图，左键旋转，Shift 加左键平移，滚轮缩放');
            };
            applyDragMode(panMode.value);
            controls.maxPolarAngle = Math.PI * .49;
            controls.minDistance = props.cityPreviewMap?10:Math.max(1, span * .015);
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
            const packagedMap=props.cityPreviewMap??geometry.data?.map;
            const geographicContext=!!packagedMap||!props.document.cityMapRegion&&!!geometry.data?.buildings.length&&hasGuangzhouContext(props.document.bounds);
            if(geographicContext)void loadGuangzhouContext(props.document.bounds,contextAbort.signal,part=>{
                disposables.push(part);
                city.add(new THREE.Mesh(part,backdrop.buildings));
                contextLoaded.value=true;
                dirty=true;
            },packagedMap,!!props.cityPreviewMap||props.document.cityMapRegion===CITY_MAP_BOUNDS,!!props.cityPreviewMap&&!props.focusBounds,props.cityPreviewMap?props.focusBounds:undefined).catch(error=>{if(!contextAbort.signal.aborted)console.warn('City map context unavailable',error);});
            // Keep the real ground's depth behavior without rendering a rectangular slab.
            const groundGeometry = new THREE.PlaneGeometry(w, l), groundMaterial = new THREE.MeshBasicMaterial({ colorWrite:false, side: THREE.DoubleSide });
            disposables.push(groundGeometry, groundMaterial);
            const ground = new THREE.Mesh(groundGeometry, groundMaterial);
            ground.position.set(w / 2, l / 2, -.1);
            ground.renderOrder = -100;
            scene.add(ground);
            const grid=!props.cityPreviewMap&&w>0&&l>0&&Number.isFinite(w)&&Number.isFinite(l)?createCampusGroundGrid(w,l):undefined;
            if(grid){scene.add(grid.root);disposables.push(grid);}
            const parts: THREE.BufferGeometry[] = [];
            let buildingsMesh:THREE.Mesh|undefined;
            let buildingEdgeMaterial:THREE.LineBasicMaterial|undefined;
            for (const building of geometry.data?.buildings ?? []) {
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
                const edges=new THREE.EdgesGeometry(merged,28);
                buildingEdgeMaterial=new THREE.LineBasicMaterial({transparent:true,depthWrite:false,toneMapped:false});
                const outline=new THREE.LineSegments(edges,buildingEdgeMaterial);
                outline.renderOrder=-3;
                buildingsMesh.add(outline);
                disposables.push(edges,buildingEdgeMaterial);
                scene.add(buildingsMesh);
            }
            const towers=createStationTowers(span);
            const draftMaterial=new THREE.MeshBasicMaterial({color:0x3b8e61,depthTest:false,depthWrite:false});
            const draftGeometry=new THREE.SphereGeometry(1,12,8);
            disposables.push(towers,draftMaterial,draftGeometry);
            const shortLabels=stationShortLabels(props.document.baseStations.map(station=>station.name||''));
            props.document.baseStations.forEach((station, i) => {
                const tower=towers.add(station);
                scene.add(tower.root);
                const label = window.document.createElement('button');
                label.type = 'button';
                label.className = 'station-label';
                const short=shortLabels[i],name=station.name||short;
                label.textContent=short;
                label.title = `${name} · 高度 ${station.heightM} m`;
                label.setAttribute('aria-label',`查看基站 ${name}`);
                label.hidden=true;
                label.onclick=()=>{
                    props.onStationFocus?.(station.id);
                    if(props.onStationSelect){mapDetail.value=null;props.onStationSelect(station.id);return;}
                    const current=mapDetail.value;mapDetail.value=current?.kind==='station'&&current.short===short?null:{kind:'station',short,name,height:station.heightM};
                };
                element.appendChild(label);
                const entry:MapLabel={element:label,object:tower.node,priority:0,offsetY:8,
                    enabled:()=>stationLabelsVisible.value&&tower.root.visible};
                stations.push({...tower,id:station.id,label:entry,name});
                mapLabels.add(entry);
            });
            let markerTap:Tap|null=null;
            canvas.addEventListener('pointerdown',e=>{
                markerTap=e.button===0&&e.isPrimary&&props.onStationSelect?tapAt(e):null;
            },{signal:stationEvents.signal});
            canvas.addEventListener('pointercancel',()=>{markerTap=null;},{signal:stationEvents.signal});
            canvas.addEventListener('pointerup',e=>{
                const tapped=isTap(markerTap,e);
                markerTap=null;
                if(!tapped||!props.onStationSelect||props.pickingStation)return;
                const ndc=pointerNdc(e,canvas);
                if(!ndc)return;
                ray.setFromCamera(ndc,camera);
                const pendingIds=new Set(props.stationDrafts?.map(marker=>marker.id));
                const visible=stations.filter(({id,root})=>root.visible&&!pendingIds.has(id));
                const match=ray.intersectObjects(visible.flatMap(({node,mast})=>[node,mast]),false)[0];
                const station=match&&visible.find(({root})=>match.object.parent===root);
                if(station){mapDetail.value=null;props.onStationFocus?.(station.id);props.onStationSelect(station.id);}
            },{signal:stationEvents.signal});
            const tallestBuilding = (geometry.data?.buildings ?? []).reduce((top,b)=>Math.max(top,b.height),0) * CAMPUS_BUILDING_HEIGHT_SCALE;
            const tallest = Math.max(tallestBuilding, ...props.document.baseStations.map(s => s.heightM));
            let viewInitialized=false;
            const setCameraView = (mode:CampusViewMode) => {
                const resultTop=props.flightFraming ? Math.max(tallest,props.flightFraming.topM)
                    : props.radioView ? props.document.bounds.maxAltitudeM+span*.15
                    : missionView.value ? props.document.bounds.maxAltitudeM : tallest;
                const focus=props.focusBounds;
                const {target,position}=props.cityPreviewMap&&mode==='overview'
                    ?citySelectionCameraPose(focus?focus.eastM-focus.westM:w,focus?focus.northM-focus.southM:l,
                        camera.aspect,camera.fov,focus?.westM??0,focus?.southM??0)
                    :campusCameraPose(w,l,tallest,resultTop,camera.aspect,camera.fov,mode,geographicContext);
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
                    towers.setTheme(previousTheme);
                    grid?.setTheme(previousTheme);
                    if(buildingEdgeMaterial){
                        buildingEdgeMaterial.color.setHex(previousTheme?0x38bdf8:0x64748b);
                        buildingEdgeMaterial.opacity=previousTheme ? .22 : .28;
                    }
                }
                // Avoid depth competition with the screen-expanded mission boundary.
                // Buildings still write depth and can occlude the boundary normally.
                groundMaterial.depthWrite = (props.mission?.boundary.length ?? 0) < 3;
                if(buildingsMesh)buildingsMesh.visible=!props.hideBuildings;
                if(grid)grid.root.visible=groundGridVisible.value;
                const pending=props.stationDrafts??[], pendingIds=new Set(pending.map(marker=>marker.id));
                for(const [id,label] of draftPins){if(!pendingIds.has(id))clearDraft(id,label);}
                for(const marker of pending){
                    let label=draftPins.get(marker.id);
                    if(!label){
                        const object=new THREE.Mesh(draftGeometry,draftMaterial);
                        object.renderOrder=15;scene.add(object);
                        const text=window.document.createElement('span');
                        text.className='station-label station-label--draft';text.textContent=marker.id;text.hidden=true;
                        element.appendChild(text);
                        label={element:text,object,priority:0,offsetY:12,enabled:()=>stationLabelsVisible.value};
                        draftPins.set(marker.id,label);mapLabels.add(label);
                    }
                    label.object.position.set(marker.xM,marker.yM,marker.heightM);
                    label.object.scale.setScalar(Math.max(.1,camera.position.distanceTo(label.object.position)*.009));
                }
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
                for(const {id,label,root,sectors,name} of stations){
                    root.visible=!pendingIds.has(id);
                    sectors.visible=sectorDirectionsVisible.value;
                    label.element.setAttribute('aria-label',(props.onStationSelect?'编辑基站 ':'查看基站 ')+name);
                }
                renderer!.render(scene, camera);
                updateMapOrientation(orientation,camera,controls!.target);
                renderMapLabels(mapLabels,camera,element.clientWidth,element.clientHeight);
            };
            draw();
            setRuntime({ scene, camera, canvas: renderer.domElement, invalidate: () => { dirty = true; } });
        }
        catch (error) {
            setRenderError(error instanceof Error ? error.message : '三维渲染初始化失败');
        }
        return () => { contextAbort.abort(); stationEvents.abort(); contextLoaded.value=false; applyView=undefined; applyDragMode=undefined; applyPickingMode=undefined; setRuntime(null); cancelAnimationFrame(frame); observer?.disconnect(); stopNavigation?.(); controls?.dispose(); draftPins.forEach((label,id)=>clearDraft(id,label)); disposables.forEach(d => d.dispose()); renderer?.dispose(); renderer?.domElement.remove(); stations.forEach(({label})=>{mapLabels.delete(label);label.element.remove();}); };
    }, () => [props.document, props.cityPreviewMap, props.focusBounds, geometry.data, geometry.isPending, geometry.isError, attempt.value]);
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
      {props.onBrowseScene&&<button type="button" class="btn secondary campus-scene-button" onClick={props.onBrowseScene}>场景</button>}
      <button type="button" class="btn secondary" aria-pressed={viewMode.value==='overview'} onClick={()=>selectView('overview')}>{props.cityPreviewMap?'俯视':'总览'}</button>
      <button type="button" class="btn secondary" aria-pressed={viewMode.value==='perspective'} onClick={()=>selectView('perspective')}>{props.cityPreviewMap?'倾斜':'近景'}</button>
      <button type="button" class="btn secondary campus-view-tool" aria-pressed={panMode.value} title={panMode.value?'恢复左键旋转':'启用左键平移（也可按住 Shift 拖动）'} aria-label="左键平移" onClick={togglePanMode}><Hand size={14} aria-hidden="true"/>平移</button>
      <button type="button" class="btn secondary campus-view-tool" title="重置视角" aria-label="重置视角" onClick={()=>applyView?.(viewMode.value)}><RotateCcw size={14} aria-hidden="true"/>复位</button>
      <div class="campus-layer-controls" role="group" aria-label="三维显示图层">
        <button type="button" class="btn secondary" aria-pressed={stationLabelsVisible.value} onClick={()=>{stationLabelsVisible.value=!stationLabelsVisible.value;}}>基站标签</button>
        <button type="button" class="btn secondary" aria-pressed={sectorDirectionsVisible.value} onClick={()=>{sectorDirectionsVisible.value=!sectorDirectionsVisible.value;}}>扇区朝向</button>
        <button type="button" class="btn secondary" aria-pressed={!props.cityPreviewMap&&groundGridVisible.value} disabled={!!props.cityPreviewMap}
            title={props.cityPreviewMap?'城市预览不显示 100 m 坐标网格':'100 m 次网格 · 500 m 主网格'} onClick={()=>{groundGridVisible.value=!groundGridVisible.value;}}>地面网格</button>
      </div>
    </div>}
    {slots.tools?.()}
    {detail&&<div class="map-feature-detail-row"><section class="map-feature-detail" aria-label={detail.kind==='station'?'基站详情':'巡检点详情'}>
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
    </section></div>}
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
    {!props.cityPreviewMap&&props.document.cityMapRegion!==CITY_MAP_BOUNDS&&geometry.data?.buildings.length === 0 && <div class="scene-message">建筑文件没有可显示的建筑轮廓。</div>}
    {!props.cityPreviewMap&&!props.document.buildingAssetId && <div class="scene-message">此区域尚未关联建筑文件。</div>}
    {props.pickingRegion&&runtime.value&&<div class="city-region-picking" tabindex={0} aria-label="在地图上拖动框选仿真范围"
        onPointerdown={beginRegionDrag} onPointermove={moveRegionDrag} onPointerup={endRegionDrag}
        onPointercancel={clearRegionDrag} onLostpointercapture={clearRegionDrag}
        onKeydown={(event:KeyboardEvent)=>{if(event.key==='Escape')props.onRegionCancel?.();}}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">{outline.value&&<polygon points={outline.value}/>}</svg>
    </div>}
    {props.pickingStation&&runtime.value&&<div class="station-position-picking" tabindex={0} aria-label="在地图上点选基站位置"
        onPointerdown={beginPlacement} onPointerup={placeStation} onPointercancel={cancelPlacementTap}
        onLostpointercapture={cancelPlacementTap}
        onKeydown={(event:KeyboardEvent)=>{if(event.key==='Escape')props.onStationCancel?.();}}/>}
    </div>
    {missionView.value && <MissionOverlay runtime={runtime.value} mapLabels={mapLabels} mission={props.mission} result={props.fleetResult} focusedId={props.focusedAircraft} trackLiftM={props.flightFraming?.liftM} onTime={props.onReplayTime} onReplan={props.onReplan} onWaypoint={openWaypoint}/>}
  </div>;
    };
}, { name: "BuildingScene", props: ["project", "document", "version", "cityPreviewMap", "focusBounds", "viewReset", "onBrowseScene", "regionBoundary", "pickingRegion", "onRegionDraw", "onRegionCancel", "pickingStation", "onStationPlace", "onStationCancel", "onStationSelect", "onStationFocus", "stationDrafts", "hideBuildings", "radioView", "radioOverlay", "flightFraming", "mission", "fleetResult", "focusedAircraft", "onReplayTime", "onReplan"], inheritAttrs: false });
export default BuildingScene;
