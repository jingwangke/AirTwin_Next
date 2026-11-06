import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../composables/lifecycle';
import { useQuery } from "@tanstack/vue-query";
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildingGeometry, type Building, type SceneDocument } from '../api/buildingGeometry';
import { pid, springAsset } from '../api/spring';
import { RadioOverlay, type SceneRuntime } from './RadioOverlay';
const BuildingScene = defineComponent((props: {
    project: string;
    document: SceneDocument;
    version: number;
    radioResult?: unknown;
    radioJobId?: string;
}, { slots }) => {
    const host = shallowRef<HTMLDivElement | null>(null), reset = shallowRef<(() => void) | null>(() => { });
    const renderError = shallowRef(''), setRenderError = (next: typeof renderError.value | ((previous: typeof renderError.value) => typeof renderError.value)) => { renderError.value = typeof next === "function" ? (next as (previous: typeof renderError.value) => typeof renderError.value)(renderError.value) : next; };
    const attempt = shallowRef(0), setAttempt = (next: typeof attempt.value | ((previous: typeof attempt.value) => typeof attempt.value)) => { attempt.value = typeof next === "function" ? (next as (previous: typeof attempt.value) => typeof attempt.value)(attempt.value) : next; };
    const runtime = shallowRef<SceneRuntime | null>(null), setRuntime = (next: typeof runtime.value | ((previous: typeof runtime.value) => typeof runtime.value)) => { runtime.value = typeof next === "function" ? (next as (previous: typeof runtime.value) => typeof runtime.value)(runtime.value) : next; };
    const geometry = reactive(useQuery(computed(() => ({ queryKey: ['building-geometry', props.project, props.document.buildingAssetId, props.version, props.document.geometrySettings, props.document.bounds], enabled: !!props.document.buildingAssetId,
        queryFn: async ({ signal }: {
            signal: AbortSignal;
        }) => {
            const bytes = await springAsset(`${pid(props.project)}/assets/${encodeURIComponent(props.document.buildingAssetId!)}/content`, signal);
            if (new Uint8Array(bytes)[0] === 80 && new Uint8Array(bytes)[1] === 75)
                throw new Error('当前三维预览支持 GeoJSON。此区域使用 SHP ZIP，请转换为 GeoJSON 后导入；不会替换成虚构建筑。');
            return buildingGeometry(JSON.parse(new TextDecoder().decode(bytes).replace(/^\uFEFF/, '')), props.document);
        }, retry: false, staleTime: Infinity }))));
    watchLifecycle(() => {
        if (!host.value || geometry.isPending && props.document.buildingAssetId || geometry.isError)
            return;
        const element = host.value;
        let renderer: THREE.WebGLRenderer | undefined, controls: OrbitControls | undefined, observer: ResizeObserver | undefined, frame = 0, dirty = true;
        const scene = new THREE.Scene(), disposables: Array<{
            dispose: () => void;
        }> = [], labels: HTMLDivElement[] = [];
        setRenderError('');
        try {
            renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
            renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
            renderer.setClearColor(0xe9edf0);
            renderer.domElement.setAttribute('aria-label', '建筑三维视图，可使用鼠标旋转、滚轮缩放、右键平移');
            renderer.domElement.tabIndex = 0;
            element.appendChild(renderer.domElement);
            renderer.domElement.addEventListener('webglcontextlost', (event: any) => { event.preventDefault(); cancelAnimationFrame(frame); setRenderError('三维图形上下文已丢失，请点击重新加载。'); });
            const { widthM: w, lengthM: l } = props.document.bounds, span = Math.max(w, l, 1);
            const camera = new THREE.PerspectiveCamera(45, 1, .1, span * 30 + 40000);
            camera.up.set(0, 0, 1);
            controls = new OrbitControls(camera, renderer.domElement);
            controls.enableDamping = true;
            controls.maxPolarAngle = Math.PI * .49;
            controls.minDistance = Math.max(1, span * .015);
            controls.maxDistance = span * 8 + 20000;
            controls.addEventListener('change', () => { dirty = true; });
            scene.add(new THREE.HemisphereLight(0xffffff, 0x68727c, 2));
            const sun = new THREE.DirectionalLight(0xffffff, 2.2);
            sun.position.set(-span, -span, span * 2);
            scene.add(sun);
            const groundGeometry = new THREE.PlaneGeometry(w, l), groundMaterial = new THREE.MeshLambertMaterial({ color: 0xd7ddd9, side: THREE.DoubleSide });
            disposables.push(groundGeometry, groundMaterial);
            const ground = new THREE.Mesh(groundGeometry, groundMaterial);
            ground.position.set(w / 2, l / 2, -.1);
            scene.add(ground);
            const material = new THREE.MeshLambertMaterial({ color: 0xaeb9c3, flatShading: true });
            disposables.push(material);
            const parts: THREE.BufferGeometry[] = [];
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
                scene.add(new THREE.Mesh(merged, material));
            }
            const lineGeometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(w, 0, 0), new THREE.Vector3(w, l, 0), new THREE.Vector3(0, l, 0), new THREE.Vector3(0, 0, 0)]);
            const lineMaterial = new THREE.LineBasicMaterial({ color: 0x758b80 });
            disposables.push(lineGeometry, lineMaterial);
            scene.add(new THREE.Line(lineGeometry, lineMaterial));
            const stationMaterial = new THREE.MeshBasicMaterial({ color: 0xb64c39 });
            disposables.push(stationMaterial);
            const stationPositions: THREE.Vector3[] = [];
            props.document.baseStations.forEach((station, i) => {
                const position = new THREE.Vector3(station.xM, station.yM, station.heightM), ballGeometry = new THREE.SphereGeometry(Math.max(1.5, span * .003), 10, 8);
                disposables.push(ballGeometry);
                const ball = new THREE.Mesh(ballGeometry, stationMaterial);
                ball.position.copy(position);
                scene.add(ball);
                const label = window.document.createElement('div');
                label.className = 'station-label';
                label.textContent = station.name || `BS${i + 1}`;
                label.title = `${station.name} · 高度 ${station.heightM} m`;
                element.appendChild(label);
                labels.push(label);
                stationPositions.push(position);
            });
            const tallest = Math.max(0, ...(geometry.data ?? []).map(b => b.height), ...props.document.baseStations.map(s => s.heightM));
            const home = () => { controls!.target.set(w / 2, l / 2, tallest * .2); camera.position.set(w / 2 + span * .8, l / 2 - span * .9, Math.max(span * .95, tallest * 1.8)); controls!.update(); };
            reset.value = home;
            home();
            const resize = () => {
                const width = element.clientWidth, height = element.clientHeight;
                if (!width || !height)
                    return;
                camera.aspect = width / height;
                camera.updateProjectionMatrix();
                renderer!.setSize(width, height, false);
                dirty = true;
            };
            observer = new ResizeObserver(resize);
            observer.observe(element);
            resize();
            const point = new THREE.Vector3();
            const draw = () => {
                frame = requestAnimationFrame(draw);
                controls!.update();
                if (!dirty)
                    return;
                dirty = false;
                renderer!.render(scene, camera);
                stationPositions.forEach((p, i) => { point.copy(p).project(camera); labels[i].style.display = point.z > 1 || point.z < -1 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1 ? 'none' : 'block'; labels[i].style.transform = `translate(${(point.x * .5 + .5) * element.clientWidth}px,${(-point.y * .5 + .5) * element.clientHeight}px) translate(-50%,-150%)`; });
            };
            draw();
            setRuntime({ scene, camera, canvas: renderer.domElement, invalidate: () => { dirty = true; } });
        }
        catch (error) {
            setRenderError(error instanceof Error ? error.message : '三维渲染初始化失败');
        }
        return () => { setRuntime(null); cancelAnimationFrame(frame); observer?.disconnect(); controls?.dispose(); disposables.forEach(d => d.dispose()); renderer?.dispose(); renderer?.domElement.remove(); labels.forEach(l => l.remove()); reset.value = () => { }; };
    }, () => [props.document, geometry.data, geometry.isPending, geometry.isError, attempt.value]);
    const error = computed(() => geometry.error || renderError.value);
    return () => {
        return <div class="building-scene"><div class="building-canvas" ref={host}/>
    <div class="scene-controls"><button class="btn secondary" onClick={() => reset.value?.()} disabled={!!error.value || geometry.isPending && !!props.document.buildingAssetId}>复位视角</button><span>北向 +Y · 高度 1:1 · v{props.version}</span></div>
    {props.radioResult !== undefined && <RadioOverlay key={props.radioJobId} runtime={runtime.value} value={props.radioResult} width={props.document.bounds.widthM} length={props.document.bounds.lengthM}/>}
    {geometry.isPending && props.document.buildingAssetId && <div class="scene-message" role="status">正在读取建筑并生成三维模型…</div>}
    {error.value && <div class="scene-message" role="alert"><p>{error.value instanceof Error ? error.value.message : error.value}</p><button class="btn secondary" onClick={() => {
                    setAttempt(n => n + 1);
                    if (props.document.buildingAssetId)
                        void geometry.refetch();
                }}>重新加载</button></div>}
    {geometry.data?.length === 0 && <div class="scene-message">建筑文件没有可显示的建筑轮廓。</div>}
    {!props.document.buildingAssetId && <div class="scene-message">此区域尚未关联建筑文件，仅显示范围与基站。</div>}
  </div>;
    };
}, { name: "BuildingScene", props: ["project", "document", "version", "radioResult", "radioJobId"], inheritAttrs: false });
export default BuildingScene;
