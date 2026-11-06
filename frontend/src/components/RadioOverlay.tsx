import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../composables/lifecycle';
import * as THREE from 'three';
import { parseRadioResult } from './RadioResult';
import { overlayFits, clippedCell } from '../api/radioOverlayGeometry';
export interface SceneRuntime {
    scene: THREE.Scene;
    camera: THREE.Camera;
    canvas: HTMLCanvasElement;
    invalidate: () => void;
}
export const RadioOverlay = defineComponent((props: {
    runtime: SceneRuntime | null;
    value: unknown;
    width: number;
    length: number;
}, { slots }) => {
    const controlsHost = shallowRef<HTMLElement | null>(null), setControlsHost = (next: typeof controlsHost.value | ((previous: typeof controlsHost.value) => typeof controlsHost.value)) => { controlsHost.value = typeof next === "function" ? (next as (previous: typeof controlsHost.value) => typeof controlsHost.value)(controlsHost.value) : next; };
    watchLifecycle(() => { setControlsHost(document.getElementById('simulation-display-controls')); }, () => []);
    const data = computed(() => parseRadioResult(props.value));
    const index = computed(() => 0);
    const metric = shallowRef<'rssDbm' | 'sinrDb'>('rssDbm'), setMetric = (next: typeof metric.value | ((previous: typeof metric.value) => typeof metric.value)) => { metric.value = typeof next === "function" ? (next as (previous: typeof metric.value) => typeof metric.value)(metric.value) : next; }, visible = shallowRef(true), setVisible = (next: typeof visible.value | ((previous: typeof visible.value) => typeof visible.value)) => { visible.value = typeof next === "function" ? (next as (previous: typeof visible.value) => typeof visible.value)(visible.value) : next; }, opacity = shallowRef(.7), setOpacity = (next: typeof opacity.value | ((previous: typeof opacity.value) => typeof opacity.value)) => { opacity.value = typeof next === "function" ? (next as (previous: typeof opacity.value) => typeof opacity.value)(opacity.value) : next; }, probe = shallowRef(''), setProbe = (next: typeof probe.value | ((previous: typeof probe.value) => typeof probe.value)) => { probe.value = typeof next === "function" ? (next as (previous: typeof probe.value) => typeof probe.value)(probe.value) : next; };
    const layer = computed(() => data.value?.layers[index.value] ?? data.value?.layers[0]), low = computed(() => metric.value === 'rssDbm' ? -120 : -20), high = computed(() => metric.value === 'rssDbm' ? -40 : 30);
    // Solver rounds grid counts up; edge cell centers can extend by half a cell.
    const compatible = computed(() => !!data.value && overlayFits(data.value, props.width, props.length));
    watchLifecycle(() => {
        const currentRuntime=props.runtime,currentData=data.value,currentLayer=layer.value;
        setProbe('');
        if (!currentRuntime || !currentData || !currentLayer || !visible.value || !compatible.value)
            return;
        const positions: number[] = [], colors: number[] = [], samples: number[] = [], color = new THREE.Color();
        currentLayer.cellCenters.forEach((p, i) => {
            const value = currentLayer[metric.value][i];
            if (value === null)
                return;
            const cell = clippedCell(p, currentData.gridResolutionM, props.width, props.length);
            if (!cell)
                return;
            const [x0, y0, x1, y1] = cell, z = currentLayer.heightM;
            // Numeric HSL avoids unsupported CSS space syntax; vertex colors use linear RGB.
            color.setHSL((240 - 240 * Math.max(0, Math.min(1, (value - low.value) / (high.value - low.value)))) / 360, .65, .48, THREE.SRGBColorSpace);
            positions.push(x0, y0, z, x1, y0, z, x1, y1, z, x0, y0, z, x1, y1, z, x0, y1, z);
            for (let j = 0; j < 6; j++)
                colors.push(color.r, color.g, color.b);
            samples.push(i, i);
        });
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        geometry.computeBoundingSphere();
        // Keep building depth tests; no depth writes from translucent slice and no coplanar fighting.
        const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: opacity.value, depthTest: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, toneMapped: false });
        const mesh = new THREE.Mesh(geometry, material);
        currentRuntime.scene.add(mesh);
        currentRuntime.invalidate();
        let down = [0, 0];
        const start = (e: PointerEvent) => { down = [e.clientX, e.clientY]; };
        const click = (e: PointerEvent) => {
            if (e.button !== 0 || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4)
                return;
            const rect = currentRuntime.canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
            ray.setFromCamera(new THREE.Vector2((e.clientX - rect.left) / rect.width * 2 - 1, -(e.clientY - rect.top) / rect.height * 2 + 1), currentRuntime.camera);
            const hits = ray.intersectObjects(currentRuntime.scene.children, false).filter(h => h.object instanceof THREE.Mesh);
            if (hits[0]?.object !== mesh) {
                setProbe('此位置无可见热力图样本，或被建筑遮挡');
                return;
            }
            const sample = samples[hits[0].faceIndex ?? -1], p = currentLayer.cellCenters[sample];
            if (p)
                setProbe(`X ${p[0].toFixed(1)} / Y ${p[1].toFixed(1)} / H ${currentLayer.heightM} m · ${metric.value === 'rssDbm' ? 'RSS' : 'SINR'} ${currentLayer[metric.value][sample]?.toFixed(2)} ${metric.value === 'rssDbm' ? 'dBm' : 'dB'}`);
        };
        currentRuntime.canvas.addEventListener('pointerdown', start);
        currentRuntime.canvas.addEventListener('pointerup', click);
        return () => { currentRuntime.canvas.removeEventListener('pointerdown', start); currentRuntime.canvas.removeEventListener('pointerup', click); currentRuntime.scene.remove(mesh); geometry.dispose(); material.dispose(); currentRuntime.invalidate(); };
    }, () => [props.runtime, data.value, layer.value, metric.value, visible.value, opacity.value, props.width, props.length, compatible.value, low.value, high.value]);
    return () => {
        if (!data.value || !compatible.value)
            return <div class="radio-overlay-controls" role="alert">无线结果格式或坐标与当前区域不匹配，未叠加。</div>;
        const controls = computed(() => <details class="radio-overlay-controls" open><summary>热力图显示</summary><div class="radio-overlay-fields"><label><input type="checkbox" checked={visible.value} onInput={(e: any) => setVisible(e.target.checked)}/> 热力图</label><span>当前显示 {layer.value?.heightM} m</span><label>指标<select value={metric.value} onChange={(e: any) => setMetric(e.target.value as typeof metric.value)}><option value="rssDbm">RSS (dBm)</option><option value="sinrDb">SINR (dB)</option></select></label><label>不透明度 {Math.round(opacity.value * 100)}%<input aria-label="热力图不透明度" type="range" min="10" max="100" value={opacity.value * 100} onInput={(e: any) => setOpacity(Number(e.target.value) / 100)}/></label></div><div class="radio-overlay-legend"><span>{low.value}</span><i /><span>{high.value} {metric.value === 'rssDbm' ? 'dBm' : 'dB'}</span></div>{probe.value && <div role="status">{probe.value}</div>}</details>);
        return controlsHost.value ? h(Teleport, { to: controlsHost.value }, controls.value) : controls.value;
    };
}, { name: "RadioOverlay", props: ["runtime", "value", "width", "length"], inheritAttrs: false });
