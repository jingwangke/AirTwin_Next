import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../composables/lifecycle';
import { tracksFrom, positionAt } from '../api/replay';
const colors = ['#0f6b78', '#b45309', '#6d5bd0', '#15803d', '#b91c1c', '#345e96', '#805f38', '#537758'];
export const Replay = defineComponent((props: {
    value: unknown;
}, { slots }) => {
    const tracks = computed(() => tracksFrom(props.value));
    const time = shallowRef(0), setTime = (next: typeof time.value | ((previous: typeof time.value) => typeof time.value)) => { time.value = typeof next === "function" ? (next as (previous: typeof time.value) => typeof time.value)(time.value) : next; }, playing = shallowRef(false), setPlaying = (next: typeof playing.value | ((previous: typeof playing.value) => typeof playing.value)) => { playing.value = typeof next === "function" ? (next as (previous: typeof playing.value) => typeof playing.value)(playing.value) : next; }, speed = shallowRef(1), setSpeed = (next: typeof speed.value | ((previous: typeof speed.value) => typeof speed.value)) => { speed.value = typeof next === "function" ? (next as (previous: typeof speed.value) => typeof speed.value)(speed.value) : next; };
    const end = computed(() => Math.max(0, ...tracks.value.map(t => t.timesSeconds[t.timesSeconds.length - 1])));
    watchLifecycle(() => {
        if (!playing.value)
            return;
        let last = performance.now();
        const timer = setInterval(() => { const now = performance.now(); const delta = (now - last) / 1000 * speed.value; last = now; setTime(t => Math.min(end.value, t + delta)); }, 50);
        return () => clearInterval(timer);
    }, () => [playing.value, speed.value, end.value]);
    watchLifecycle(() => {
        if (time.value >= end.value)
            setPlaying(false);
    }, () => [time.value, end.value]);
    return () => {
        if (!tracks.value.length)
            return <div class="map-placeholder">该结果不含可回放的多机轨迹。无线图原始数值可在结果 JSON 中查看。</div>;
        const points = computed(() => tracks.value.flatMap(t => t.points)), xs = computed(() => points.value.map(p => p[0])), ys = computed(() => points.value.map(p => p[1]));
        const minX = computed(() => Math.min(...xs.value) - 10), minY = computed(() => Math.min(...ys.value) - 10), w = computed(() => Math.max(...xs.value) - minX.value + 10), h = computed(() => Math.max(...ys.value) - minY.value + 10);
        const size = computed(() => Math.max(w.value, h.value)), radius = computed(() => size.value / 100);
        return <div class="live-replay"><p>真实规划轨迹 · 局部 ENU 平面投影（非三维地图，非实时遥测）</p>
    <svg viewBox={`${minX.value} ${minY.value} ${w.value} ${h.value}`} role="img" aria-label="无人机规划轨迹回放" preserveAspectRatio="xMidYMid meet">
      {tracks.value.map((t, i) => { const p = positionAt(t, time.value); return <g key={t.uavId}><polyline points={t.points.map(p => `${p[0]},${minY.value + h.value - (p[1] - minY.value)}`).join(' ')} fill="none" stroke={colors[i]} stroke-width={radius.value / 3}/><circle cx={p[0]} cy={minY.value + h.value - (p[1] - minY.value)} r={radius.value} fill={colors[i]}/><text x={p[0] + radius.value * 2} y={minY.value + h.value - (p[1] - minY.value)} font-size={radius.value * 2}>{t.uavId}</text></g>; })}
    </svg><div class="live-actions"><button class="btn secondary" disabled={end.value === 0} onClick={() => {
                if (time.value >= end.value)
                    setTime(0);
                setPlaying(!playing.value);
            }}>{playing.value ? '暂停' : '播放'}</button><button class="btn secondary" onClick={() => { setPlaying(false); setTime(0); }}>复位</button><label>倍速<select value={speed.value} onChange={(e: any) => setSpeed(Number(e.target.value))}>{[.5, 1, 2, 4].map(s => <option key={s} value={s}>{s}×</option>)}</select></label><input aria-label="回放时刻" type="range" min={0} max={end.value} step={.1} value={time.value} onInput={(e: any) => { setPlaying(false); setTime(Number(e.target.value)); }}/><span>{time.value.toFixed(1)} / {end.value.toFixed(1)} s</span></div>
    <div>{tracks.value.map(t => <span key={t.uavId} class="live-position">{t.uavId}: {positionAt(t, time.value).map(v => v.toFixed(1)).join(', ')} m</span>)}</div></div>;
    };
}, { name: "Replay", props: ["value"], inheritAttrs: false });
