import { computed, defineComponent, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue';
import { useQuery } from '@tanstack/vue-query';
import { Pencil } from 'lucide-vue-next';
import { pid, ServiceError, spring } from '../api/spring';
import { applyStationEdits, saveStationEdits, stationEdits, type SceneSnapshot, type SectorEditField, type StationPositionField } from '../api/sceneStationEdit';

type Parameter = { label: string; unit: string; hint?: string };
const positionFields: Record<StationPositionField, Parameter> = {
    xM: { label: 'X（向东）', unit: 'm' },
    yM: { label: 'Y（向北）', unit: 'm' },
    heightM: { label: '高度（Z）', unit: 'm' },
};
const antennaFields: Record<SectorEditField, Parameter> = {
    azimuthDeg: { label: '方位角', unit: '°', hint: '正北为 0°，顺时针增加。' },
    mechanicalTiltDeg: { label: '机械下倾角', unit: '°', hint: '正值向下，负值向上。' },
    electricalTiltDeg: { label: '电子下倾角', unit: '°', hint: '正值向下，负值向上。' },
};
const coordinateFormat = new Intl.NumberFormat('zh-CN', { useGrouping: false, maximumFractionDigits: 3 });
function parameters(fields: Array<Parameter & { value?: number | null }>) {
    return <dl class="station-param-grid">{fields.map(({ label, unit, hint, value }) =>
        <div key={label} class="station-param">
            <dt title={hint}>{label}</dt>
            <dd>{typeof value === 'number' && Number.isFinite(value) ? <>
                {coordinateFormat.format(value)}<span class="station-unit">{unit}</span>
            </> : '—'}</dd>
        </div>)}</dl>;
}

export const RegionSummary = defineComponent((props: {
    project: string;
    snapshot: SceneSnapshot;
    currentVersion: number;
    onSaved: (project: string, scene: SceneSnapshot, keepOpen: boolean) => void;
    onOpenCurrent: () => void;
    onReload: () => void;
}) => {
    const buildingId = computed(() => props.snapshot.document.buildingAssetId);
    const asset = reactive(useQuery(computed(() => ({
        queryKey: ['region-asset', props.project, buildingId.value],
        enabled: !!buildingId.value,
        queryFn: ({ signal }: { signal: AbortSignal }) => spring<{ filename: string; byte_size: number }>(
            `${pid(props.project)}/assets/${buildingId.value}`, { signal }),
        retry: false,
    }))));
    const editing = ref<ReturnType<typeof stationEdits> | null>(null);
    const base = shallowRef<SceneSnapshot>();
    const saving = ref(false), conflict = ref(false), error = ref('');
    let mounted = true;
    onBeforeUnmount(() => { mounted = false; });
    const historical = computed(() => props.snapshot.version !== props.currentVersion);
    const prepared = computed(() => {
        if (!base.value || !editing.value) return undefined;
        try { return applyStationEdits(base.value.document, editing.value); }
        catch (err) { return { error: (err as Error).message }; }
    });
    const reset = () => { editing.value = null; base.value = undefined; error.value = ''; conflict.value = false; };
    watch(() => [props.project, props.snapshot.id, props.snapshot.version], reset);
    function begin() {
        if (historical.value) return;
        base.value = props.snapshot;
        editing.value = stationEdits(base.value.document);
        error.value = '';
    }
    async function submit(e: Event) {
        e.preventDefault();
        const changes = prepared.value, original = base.value, project = props.project;
        if (!changes || !original || saving.value || historical.value || conflict.value) return;
        if ('error' in changes) { error.value = changes.error; return; }
        if (!changes.changed) return;
        saving.value = true; error.value = '';
        try {
            const saved = await saveStationEdits(project, original.id, original.version, changes.document);
            props.onSaved(project, saved, mounted);
            reset();
        } catch (err) {
            if (err instanceof ServiceError && err.code === 409) {
                conflict.value = true;
                error.value = '场景已被更新。本次修改未保存，请重新载入当前版本后再修改。';
            } else error.value = (err as Error).message;
        } finally { saving.value = false; }
    }
    function numeric({ label, unit, hint }: Parameter, value: string, update: (value: string) => void, disabled = false) {
        return <label key={label} class="station-param" title={hint}>
            <span>{label} <span class="station-unit">{unit}</span></span>
            <input type="number" step="any" value={value} disabled={disabled}
                onInput={(event: Event) => { update((event.target as HTMLInputElement).value); if (!conflict.value) error.value = ''; }}/>
        </label>;
    }
    return () => {
        const { document, version } = props.snapshot, { baseStations } = document;
        const draft = editing.value;
        const changes = prepared.value;
        return <section class="region-summary">
            <h3>{document.name}</h3>
            <p>显示版本 v{version} · {document.bounds.widthM.toFixed(0)} × {document.bounds.lengthM.toFixed(0)} 米</p>
            <h4>建筑数据</h4>
            {!buildingId.value ? <p>未关联建筑文件</p> : <>
                <p class="asset-filename">{asset.data?.filename ?? (asset.isPending ? '正在读取建筑文件…' : '建筑文件')}</p>
                {asset.data && <p>{(asset.data.byte_size / 1000000).toFixed(2)} MB · {document.geometrySettings?.inputCoordinates ?? 'WGS84'}</p>}
                {asset.error && <p role="alert">建筑文件信息加载失败 <button onClick={() => void asset.refetch()}>重试</button></p>}
            </>}
            <div class="station-heading">
                <h4>基站数据</h4>
                {baseStations.length>0 && !draft && (historical.value
                    ? <button type="button" class="btn secondary" onClick={props.onOpenCurrent}>打开当前版本</button>
                    : <button type="button" class="btn secondary" onClick={begin}><Pencil size={14}/>编辑基站</button>)}
            </div>
            <p>{baseStations.length} 个基站 · {baseStations.reduce((n, b) => n + b.sectors.length, 0)} 个扇区</p>
            <form class="station-config" onSubmit={submit} novalidate>
                <fieldset disabled={saving.value || historical.value && !!draft || conflict.value}>
                    {baseStations.map((station, i) => <details key={station.id} open={draft && i===0 ? true : undefined}>
                        <summary>{station.name || station.id} · {station.sectors.length} 扇区</summary>
                        <div class="station-details-body">
                            <div class="station-position">
                                <div class="station-subheading"><b>基站位置</b><span>场景局部坐标</span></div>
                                {draft ? <div class="station-param-grid">
                                    {(Object.keys(positionFields) as StationPositionField[]).map(field =>
                                        numeric(positionFields[field], draft[i][field], value => { draft[i][field] = value; }))}
                                </div> : parameters((Object.keys(positionFields) as StationPositionField[]).map(field =>
                                    ({ ...positionFields[field], value: station[field] })))}
                            </div>
                            {station.sectors.map((sector, j) => <div class="sector-summary" key={sector.id ?? j}>
                                <div class="station-subheading"><b>扇区 {sector.id ?? j+1}</b>
                                    {sector.pattern==='OMNI' && <span>全向天线</span>}</div>
                                {sector.pattern!=='OMNI' && (draft ? <div class="station-param-grid">
                                    {(Object.keys(antennaFields) as SectorEditField[]).map(field =>
                                        numeric(antennaFields[field], draft[i].sectors[j][field], value => { draft[i].sectors[j][field] = value; },
                                            field==='electricalTiltDeg' && sector.txPorts===1 && sector.electricalTiltDeg===0))}
                                </div> : parameters((Object.keys(antennaFields) as SectorEditField[]).map(field =>
                                    ({ ...antennaFields[field], value: sector[field] }))))}
                                {parameters([
                                    { label: '载波频率', unit: 'MHz', value: sector.frequencyMhz },
                                    { label: '发射功率', unit: 'dBm', value: sector.txPowerDbm },
                                ])}
                            </div>)}
                        </div>
                    </details>)}
                </fieldset>
                {draft && <>
                    {(error.value || historical.value) && <p role="alert" class="live-error">{error.value || '这个版本已不是当前版本，不能保存。'}</p>}
                    <div class="station-edit-actions">
                        <button type="button" class="btn secondary" disabled={saving.value} onClick={reset}>取消</button>
                        {conflict.value || historical.value
                            ? <button type="button" class="btn primary" onClick={props.onReload}>重新载入</button>
                            : <button type="submit" class="btn primary" disabled={saving.value || !changes || ('changed' in changes && !changes.changed)}>
                                {saving.value ? '正在保存…' : '保存基站参数'}
                            </button>}
                    </div>
                </>}
            </form>
        </section>;
    };
}, { name: 'RegionSummary', props: ['project', 'snapshot', 'currentVersion', 'onSaved', 'onOpenCurrent', 'onReload'], inheritAttrs: false });
