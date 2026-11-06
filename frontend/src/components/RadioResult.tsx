import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../composables/lifecycle';
import limits from '../../../compute/radio_limits.json';
export interface Layer {
    heightM: number;
    cellCenters: number[][];
    rssDbm: (number | null)[];
    sinrDb: (number | null)[];
}
export function parseRadioResult(value: unknown): {
    layers: Layer[];
    gridResolutionM: number;
} | null {
    if (!value || typeof value !== 'object')
        return null;
    const v = value as {
        layers?: Layer[];
        gridResolutionM?: number;
    };
    if (!Array.isArray(v.layers) || !v.layers.length || v.layers.length > 5 || typeof v.gridResolutionM !== 'number' || !Number.isFinite(v.gridResolutionM) || v.gridResolutionM <= 0)
        return null;
    let total = 0;
    for (const l of v.layers) {
        if (!l || !Number.isFinite(l.heightM) || !Array.isArray(l.cellCenters) || !l.cellCenters.length)
            return null;
        total += l.cellCenters.length;
        if (total > limits.maxCells || l.cellCenters.some(p => !Array.isArray(p) || p.length !== 3 || p.some(x => !Number.isFinite(x))))
            return null;
        for (const data of [l.rssDbm, l.sinrDb])
            if (!Array.isArray(data) || data.length !== l.cellCenters.length || data.some(x => x !== null && (typeof x !== 'number' || !Number.isFinite(x))))
                return null;
    }
    return { layers: v.layers, gridResolutionM: v.gridResolutionM };
}
export const RadioResult = defineComponent((props: {
    value: unknown;
}, { slots }) => {
    const data = computed(() => parseRadioResult(props.value)), canvas = shallowRef<HTMLCanvasElement | null>(null);
    const index = shallowRef(0), setIndex = (next: typeof index.value | ((previous: typeof index.value) => typeof index.value)) => { index.value = typeof next === "function" ? (next as (previous: typeof index.value) => typeof index.value)(index.value) : next; }, metric = shallowRef<'rssDbm' | 'sinrDb'>('rssDbm'), setMetric = (next: typeof metric.value | ((previous: typeof metric.value) => typeof metric.value)) => { metric.value = typeof next === "function" ? (next as (previous: typeof metric.value) => typeof metric.value)(metric.value) : next; }, probe = shallowRef(''), setProbe = (next: typeof probe.value | ((previous: typeof probe.value) => typeof probe.value)) => { probe.value = typeof next === "function" ? (next as (previous: typeof probe.value) => typeof probe.value)(probe.value) : next; };
    const layer = computed(() => data.value?.layers[index.value]), low = computed(() => metric.value === 'rssDbm' ? -120 : -20), high = computed(() => metric.value === 'rssDbm' ? -40 : 30);
    const geometry = computed(() => {
        if (!data.value || !layer.value)
            return null;
        const xs = layer.value.cellCenters.map(p => p[0]), ys = layer.value.cellCenters.map(p => p[1]), g = data.value.gridResolutionM;
        const x = Math.min(...xs) - g / 2, y = Math.min(...ys) - g / 2;
        return { x, y, w: Math.max(...xs) + g / 2 - x, h: Math.max(...ys) + g / 2 - y, g };
    });
    watchLifecycle(() => {
        const currentLayer=layer.value,currentGeometry=geometry.value;
        const ctx = canvas.value?.getContext('2d');
        if (!ctx || !currentLayer || !currentGeometry)
            return;
        ctx.fillStyle = '#dfe5e8';
        ctx.fillRect(0, 0, 800, 500);
        const scale = Math.min(800 / currentGeometry.w, 500 / currentGeometry.h), ox = (800 - currentGeometry.w * scale) / 2, oy = (500 - currentGeometry.h * scale) / 2;
        currentLayer.cellCenters.forEach((p, i) => {
            const v = currentLayer[metric.value][i];
            if (v === null)
                return;
            const ratio = Math.max(0, Math.min(1, (v - low.value) / (high.value - low.value)));
            ctx.fillStyle = `hsl(${240 - 240 * ratio} 65% 48%)`;
            ctx.fillRect(ox + (p[0] - currentGeometry.g / 2 - currentGeometry.x) * scale, oy + (currentGeometry.y + currentGeometry.h - p[1] - currentGeometry.g / 2) * scale, currentGeometry.g * scale + .1, currentGeometry.g * scale + .1);
        });
    }, () => [layer.value, metric.value, geometry.value, low.value, high.value]);
    return () => {
        const currentLayer=layer.value,currentGeometry=geometry.value;
        if (!data.value || !currentLayer || !currentGeometry)
            return <div class="map-placeholder">无线图格式不受支持或数据不完整，请查看原始结果。</div>;
        return <div class="live-replay"><div class="live-actions"><label>高度<select value={index.value} onChange={(e: any) => { setIndex(Number(e.target.value)); setProbe(''); }}>{data.value.layers.map((l, i) => <option key={i} value={i}>{l.heightM} m</option>)}</select></label><label>指标<select value={metric.value} onChange={(e: any) => { setMetric(e.target.value as typeof metric.value); setProbe(''); }}><option value="rssDbm">RSS (dBm)</option><option value="sinrDb">SINR (dB)</option></select></label><span>固定色标：{low.value}（蓝）至 {high.value}（红），灰色为无有效样本</span></div>
    <canvas ref={canvas} width={800} height={500} style={{ width: '100%', minHeight: 0, flex: 1, objectFit: 'contain' }} aria-label="真实无线图，局部东-北坐标" onClick={(e: any) => {
                const rect = e.currentTarget.getBoundingClientRect(), display = Math.min(rect.width / 800, rect.height / 500), px = (e.clientX - rect.left - (rect.width - 800 * display) / 2) / display, py = (e.clientY - rect.top - (rect.height - 500 * display) / 2) / display;
                const scale = Math.min(800 / currentGeometry.w, 500 / currentGeometry.h), x = currentGeometry.x + (px - (800 - currentGeometry.w * scale) / 2) / scale, y = currentGeometry.y + currentGeometry.h - (py - (500 - currentGeometry.h * scale) / 2) / scale;
                const i = currentLayer.cellCenters.findIndex(p => Math.abs(p[0] - x) <= currentGeometry.g / 2 && Math.abs(p[1] - y) <= currentGeometry.g / 2);
                setProbe(i < 0 ? '点击位置不在网格内' : `x=${currentLayer.cellCenters[i][0].toFixed(1)} m，y=${currentLayer.cellCenters[i][1].toFixed(1)} m，${metric.value === 'rssDbm' ? 'RSS' : 'SINR'}=${currentLayer[metric.value][i]?.toFixed(2) ?? '无有效样本'} ${metric.value === 'rssDbm' ? 'dBm' : 'dB'}`);
            }}/><p role="status">{probe.value || '点击网格查看数值。上方为北、右方为东；二维无线结果，不含建筑叠加。'}</p><p>RSS 为接收信道功率，不等同于标准参考信号 RSRP；固定色标之外的值以端点颜色显示，数值不截断。</p></div>;
    };
}, { name: "RadioResult", props: ["value"], inheritAttrs: false });
