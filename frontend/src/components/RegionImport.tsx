import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../composables/lifecycle';
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { FilePicker } from './FilePicker';
import { CheckCircle2, ArrowRight } from "lucide-vue-next";
import { pid, spring, states, type Page, type Job } from '../api/spring';
import { jobKindLabels } from './JobRecord';
import { formatJobTime } from '../api/jobTime';
interface Asset {
    id: string;
    filename: string;
    kind: string;
}
interface Draft {
    name: string;
    description: string;
    bounds: Record<string, number>;
    baseStations: Array<{
        name: string;
        xM: number;
        yM: number;
        heightM: number;
        sectors: Array<{
            id: string;
            azimuthDeg: number;
            mechanicalTiltDeg: number;
            electricalTiltDeg: number;
            txPowerDbm: number;
            frequencyMhz: number;
        }>;
    }>;
    buildingAssetId: string;
    geometrySettings: {
        inputCoordinates: string;
        heightField: string;
    };
}
interface Preview {
    bounds: Draft['bounds'];
    geometrySettings: Draft['geometrySettings'];
    buildingCount: number;
    warnings: string[];
}
export const RegionImport = defineComponent((props: {
    project: string;
    scene?: string;
    version?: number;
    affected: Job[];
    impactState: 'loading'|'error'|'ready';
    onRetryImpact: ()=>void;
    onClose: ()=>void;
    onSaved: (id: string) => void;
}, { slots }) => {
    const root = computed(() => pid(props.project)), cache = useQueryClient();
    const step=shallowRef<1|2|3>(1);
    const name = shallowRef(''), setName = (next: typeof name.value | ((previous: typeof name.value) => typeof name.value)) => { name.value = typeof next === "function" ? (next as (previous: typeof name.value) => typeof name.value)(name.value) : next; }, asset = shallowRef(''), setAsset = (next: typeof asset.value | ((previous: typeof asset.value) => typeof asset.value)) => { asset.value = typeof next === "function" ? (next as (previous: typeof asset.value) => typeof asset.value)(asset.value) : next; }, building = shallowRef<File | null>(null), setBuilding = (next: typeof building.value | ((previous: typeof building.value) => typeof building.value)) => { building.value = typeof next === "function" ? (next as (previous: typeof building.value) => typeof building.value)(building.value) : next; }, stations = shallowRef<File | null>(null), setStations = (next: typeof stations.value | ((previous: typeof stations.value) => typeof stations.value)) => { stations.value = typeof next === "function" ? (next as (previous: typeof stations.value) => typeof stations.value)(stations.value) : next; };
    const field = shallowRef(''), setField = (next: typeof field.value | ((previous: typeof field.value) => typeof field.value)) => { field.value = typeof next === "function" ? (next as (previous: typeof field.value) => typeof field.value)(field.value) : next; }, draft = shallowRef<Draft | null>(null), setDraft = (next: typeof draft.value | ((previous: typeof draft.value) => typeof draft.value)) => { draft.value = typeof next === "function" ? (next as (previous: typeof draft.value) => typeof draft.value)(draft.value) : next; }, warnings = shallowRef<string[]>([]), setWarnings = (next: typeof warnings.value | ((previous: typeof warnings.value) => typeof warnings.value)) => { warnings.value = typeof next === "function" ? (next as (previous: typeof warnings.value) => typeof warnings.value)(warnings.value) : next; }, count = shallowRef(0), setCount = (next: typeof count.value | ((previous: typeof count.value) => typeof count.value)) => { count.value = typeof next === "function" ? (next as (previous: typeof count.value) => typeof count.value)(count.value) : next; };
    const replace = shallowRef(false), setReplace = (next: typeof replace.value | ((previous: typeof replace.value) => typeof replace.value)) => { replace.value = typeof next === "function" ? (next as (previous: typeof replace.value) => typeof replace.value)(replace.value) : next; };
    const source = shallowRef<'upload' | 'existing'>('upload'), setSource = (next: typeof source.value | ((previous: typeof source.value) => typeof source.value)) => { source.value = typeof next === "function" ? (next as (previous: typeof source.value) => typeof source.value)(source.value) : next; };
    const buildingUpload = shallowRef<{
        file: File;
        id: string;
    } | null>(null), setBuildingUpload = (next: typeof buildingUpload.value | ((previous: typeof buildingUpload.value) => typeof buildingUpload.value)) => { buildingUpload.value = typeof next === "function" ? (next as (previous: typeof buildingUpload.value) => typeof buildingUpload.value)(buildingUpload.value) : next; };
    const stationUpload = shallowRef<{
        file: File;
        id: string;
    } | null>(null), setStationUpload = (next: typeof stationUpload.value | ((previous: typeof stationUpload.value) => typeof stationUpload.value)) => { stationUpload.value = typeof next === "function" ? (next as (previous: typeof stationUpload.value) => typeof stationUpload.value)(stationUpload.value) : next; };
    const files = reactive(useQuery(computed(() => ({ queryKey: ['region-assets', props.project], queryFn: () => spring<Page<Asset>>(`${root.value}/assets?size=100`), retry: false }))));
    const upload = async (file: File, kind: string) => {
        if (file.size < 1 || file.size > 5000000)
            throw new Error('单个文件必须为 1–5,000,000 字节');
        const body = new FormData();
        body.append('kind', kind);
        body.append('file', file);
        const saved = await spring<Asset>(`${root.value}/assets`, { method: 'POST', body });
        void files.refetch();
        return saved.id;
    };
    const preview = reactive(useMutation({ mutationFn: async () => {
            setDraft(null);
            if (!name.value.trim())
                throw new Error('请填写区域名称');
            if (source.value === 'upload' ? !building.value : !asset.value)
                throw new Error('请选择建筑 GeoJSON，或使用已上传文件');
            if (!stations.value)
                throw new Error('请选择基站 XLSX 文件');
            const id = source.value === 'upload' && building.value ? (buildingUpload.value?.file === building.value ? buildingUpload.value.id : await upload(building.value, 'BUILDINGS_GEOJSON')) : asset.value;
            if (source.value === 'upload' && building.value)
                setBuildingUpload({ file: building.value, id });
            const geometry = await spring<Preview>(`${root.value}/imports/buildings/${encodeURIComponent(id)}/preview?heightField=${encodeURIComponent(field.value)}`);
            const stationId = stationUpload.value?.file === stations.value ? stationUpload.value.id : await upload(stations.value, 'BASE_STATIONS_XLSX');
            setStationUpload({ file: stations.value, id: stationId });
            const document: Draft = { name: name.value.trim(), description: '', bounds: geometry.bounds, baseStations: [], buildingAssetId: id, geometrySettings: geometry.geometrySettings };
            const result = await spring<{
                document: Draft;
                warnings: string[];
            }>(`${root.value}/imports/base-stations/${stationId}/preview`, { method: 'POST', body: JSON.stringify(document) });
            return { document: result.document, warnings: [...geometry.warnings, ...result.warnings], count: geometry.buildingCount };
        }, onSuccess: r => { setDraft(r.document); setWarnings(r.warnings); setCount(r.count); step.value=2; } }));
    const save = reactive(useMutation({ mutationFn: async () => {
            if (!draft.value)
                throw new Error('请先预览导入数据');
            if(step.value!==3||replace.value&&props.impactState!=='ready')throw new Error('请先核对区域变更及受影响的任务。');
            if (replace.value && props.scene && props.version)
                return spring<{
                    id: string;
                }>(`${root.value}/scenes/${encodeURIComponent(props.scene)}`, { method: 'PUT', body: JSON.stringify({ expectedVersion: props.version, document: draft.value }) });
            return spring<{
                id: string;
            }>(`${root.value}/scenes`, { method: 'POST', body: JSON.stringify(draft.value) });
        }, onSuccess: r => { setDraft(null); void cache.invalidateQueries({ queryKey: ['live-scenes', props.project] }); props.onSaved(r.id); } }));
    const busy = computed(() => preview.isPending || save.isPending), error = computed(() => preview.error || save.error || files.error);
    return () => {
        return <section class="region-import-wizard"><h3>导入区域</h3>
    <ol class="import-steps" aria-label="导入步骤">{['上传','预览','确认'].map((label,i)=><li key={label} aria-current={step.value===i+1?'step':undefined} data-done={step.value>i+1}><span>{i+1}</span>{label}</li>)}</ol>
    {step.value===1&&<><fieldset disabled={busy.value} style={{ border: 0, padding: 0 }} onChange={() => setDraft(null)}>
      {props.scene && <label><span><input type="checkbox" checked={replace.value} onInput={(e: any) => setReplace(e.target.checked)}/> 替换当前区域数据，保留历史；保存后需重新计算。</span></label>}
      <label>区域名称<input placeholder="例如：华工五山校区" maxlength={100} value={name.value} onInput={(e: any) => setName(e.target.value)}/></label>
      <div class="field-section-title"><span>01</span> 建筑数据</div>
      <div class="source-switch" role="group" aria-label="建筑来源">
        <button type="button" aria-pressed={source.value === 'upload'} onClick={() => { setSource('upload'); setDraft(null); }}>上传文件</button>
        <button type="button" aria-pressed={source.value === 'existing'} onClick={() => { setSource('existing'); setDraft(null); }}>已有文件</button>
      </div>
      {source.value === 'upload' ? <FilePicker label="建筑文件" hint="WGS84 GeoJSON · 最大 5 MB" accept=".geojson,.json" file={building.value} onChange={f => { setBuilding(f); setDraft(null); }}/> :
                <label>已上传建筑<select value={asset.value} onChange={(e: any) => { setAsset(e.target.value); setDraft(null); }}><option value="">选择文件</option>{files.data?.rows.filter(a => a.kind === 'BUILDINGS_GEOJSON').map(a => <option key={a.id} value={a.id}>{a.filename}</option>)}</select>{files.isPending && <small>正在加载文件…</small>}{files.data && !files.data.rows.some(a => a.kind === 'BUILDINGS_GEOJSON') && <small>暂无建筑文件，请切换到上传文件。</small>}</label>}
      <div class="field-section-title"><span>02</span> 基站数据</div>
      <FilePicker label="基站文件" hint="Excel 工作簿 · .xlsx · 最大 5 MB" accept=".xlsx" file={stations.value} onChange={f => { setStations(f); setDraft(null); }}/>
      <details class="import-options"><summary>解析选项</summary><label>建筑高度字段<input placeholder="自动识别 Height、height_m" value={field.value} onInput={(e: any) => setField(e.target.value)}/></label><p>高度单位为米。SHP 与本地坐标数据请使用下方高级导入。</p></details>
    </fieldset>
    <div class="live-actions"><button type="button" class="btn secondary" disabled={busy.value} onClick={props.onClose}>取消</button>
      <button type="button" class="btn primary" disabled={busy.value} onClick={() => preview.mutate()}>{preview.isPending ? '正在上传并解析…' : '上传并预览'}</button></div></>}
    {error.value && <p role="alert" class="live-error">{error.value instanceof Error ? error.value.message : '导入失败'}</p>}
    {step.value===2&&draft.value && <div class="import-preview"><div class="preview-heading"><CheckCircle2 size={17}/><h4>预览已生成</h4></div>
      <h4>{draft.value.name}</h4><dl class="preview-stats"><div><dt>建筑</dt><dd>{count.value.toLocaleString()} <small>栋</small></dd></div><div><dt>基站</dt><dd>{draft.value.baseStations.length} <small>个</small></dd></div><div><dt>范围</dt><dd>{draft.value.bounds.widthM} × {draft.value.bounds.lengthM} <small>m</small></dd></div></dl>
      <details><summary>坐标与解析信息</summary><p>WGS84 原点 <span class="mono">{draft.value.bounds.originLongitude.toFixed(6)}, {draft.value.bounds.originLatitude.toFixed(6)}</span></p><p>高度字段：<code>{draft.value.geometrySettings.heightField}</code></p></details>
      <details><summary>检查基站与扇区参数</summary>{draft.value.baseStations.map((bs, i) => <div class="station-preview" key={i}><h4>{bs.name}</h4><p class="mono">X {bs.xM.toFixed(1)} / Y {bs.yM.toFixed(1)} / H {bs.heightM.toFixed(1)} m</p><div class="preview-table-wrap"><table class="preview-table"><thead><tr><th>扇区</th><th>方位角</th><th>机械下倾</th><th>电下倾</th><th>功率 dBm</th><th>频率 MHz</th></tr></thead><tbody>{bs.sectors.map(sc => <tr key={sc.id}><td>{sc.id}</td><td>{sc.azimuthDeg}°</td><td>{sc.mechanicalTiltDeg}°</td><td>{sc.electricalTiltDeg}°</td><td>{sc.txPowerDbm}</td><td>{sc.frequencyMhz}</td></tr>)}</tbody></table></div></div>)}</details>
      {warnings.value.length > 0 && <details class="preview-warnings" open><summary>需确认的解析提示 · {warnings.value.length}</summary><ul>{warnings.value.map((w, i) => <li key={i}>{w}</li>)}</ul></details>}
      <div class="live-actions"><button type="button" class="btn secondary" onClick={()=>{step.value=1;}}>返回上传</button>
        <button type="button" class="btn primary" onClick={()=>{step.value=3;}}>下一步<ArrowRight size={15}/></button></div>
    </div>}
    {step.value===3&&draft.value&&<section class="import-preview">
      <h4>{replace.value?`替换区域 · v${props.version} → v${(props.version??0)+1}`:'新建区域'}</h4>
      <p>{draft.value.name} · {count.value.toLocaleString()} 栋建筑 · {draft.value.baseStations.length} 个基站</p>
      {replace.value?<><p>以下任务仍保留在 v{props.version}，不能作为新版结果使用；新版需要重新计算。</p>
        {props.impactState==='loading'?<p role="status">正在核对历史任务…</p>:props.impactState==='error'?<p role="alert">影响清单未能读取。 <button type="button" onClick={props.onRetryImpact}>重试</button></p>
          :props.affected.length?<ul class="import-affected">{props.affected.map(job=><li key={job.id}><b>{jobKindLabels[job.kind]??job.kind}</b> · {states[job.state]??job.state}
            <small>{formatJobTime(job.created_at)??job.id.slice(0,8)}</small></li>)}</ul>:<p>当前版本没有需要重算的历史任务。</p>}
      </>:<p>新建区域不会影响现有计算记录。</p>}
      <div class="live-actions"><button type="button" class="btn secondary" disabled={busy.value} onClick={()=>{step.value=2;}}>返回预览</button>
        <button type="button" class="btn primary" disabled={busy.value||replace.value&&props.impactState!=='ready'} onClick={()=>save.mutate()}>{save.isPending?'保存中…':'确认并保存'}</button></div>
    </section>}
  </section>;
    };
}, { name: "RegionImport", props: ["project", "scene", "version","affected","impactState","onRetryImpact","onClose","onSaved"], inheritAttrs: false });
