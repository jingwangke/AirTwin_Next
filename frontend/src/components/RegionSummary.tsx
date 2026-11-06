import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../composables/lifecycle';
import { useQuery } from "@tanstack/vue-query";
import { pid, spring } from '../api/spring';
import type { SceneDocument } from '../api/buildingGeometry';
export const RegionSummary = defineComponent((props: {
    project: string;
    document: SceneDocument;
    version: number;
}, { slots }) => {
    const asset = reactive(useQuery(computed(() => ({ queryKey: ['region-asset', props.project, props.document.buildingAssetId], enabled: !!props.document.buildingAssetId, queryFn: ({ signal }: {
            signal: AbortSignal;
        }) => spring<{
            filename: string;
            byte_size: number;
        }>(`${pid(props.project)}/assets/${props.document.buildingAssetId}`, { signal }), retry: false }))));
    return () => {
        return <section class="region-summary"><h3>{props.document.name}</h3><p>显示版本 v{props.version} · {props.document.bounds.widthM.toFixed(0)} × {props.document.bounds.lengthM.toFixed(0)} 米</p><h4>建筑数据</h4>{!props.document.buildingAssetId ? <p>未关联建筑文件</p> : <><p class="asset-filename">{asset.data?.filename ?? (asset.isPending ? '正在读取建筑文件…' : '建筑文件')}</p>{asset.data && <p>{(asset.data.byte_size / 1000000).toFixed(2)} MB · {props.document.geometrySettings?.inputCoordinates ?? 'WGS84'}</p>}{asset.error && <p role="alert">建筑文件信息加载失败 <button onClick={() => void asset.refetch()}>重试</button></p>}</>}<h4>基站数据</h4><p>{props.document.baseStations.length} 个基站 · {props.document.baseStations.reduce((n, b) => n + b.sectors.length, 0)} 个扇区</p>{props.document.baseStations.map(b => <details key={b.id}><summary>{b.name || b.id} · {b.sectors.length} 扇区</summary><p>X {b.xM.toFixed(1)} / Y {b.yM.toFixed(1)} m<br />高度 {b.heightM} m</p>{b.sectors.map((raw, i) => { const s = raw as Record<string, unknown>; return <div class="sector-summary" key={i}><b>扇区 {String(s.id ?? i + 1)}</b><p>方位角 {String(s.azimuthDeg ?? '—')}° · 机械下倾 {String(s.mechanicalTiltDeg ?? '—')}° · 电下倾 {String(s.electricalTiltDeg ?? '—')}°<br />频率 {String(s.frequencyMhz ?? '—')} MHz · 功率 {String(s.txPowerDbm ?? '—')} dBm</p></div>; })}</details>)}</section>;
    };
}, { name: "RegionSummary", props: ["project", "document", "version"], inheritAttrs: false });
