import { computed, defineComponent, nextTick, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue';
import { useQuery } from '@tanstack/vue-query';
import { MapPinPlus, Pencil } from 'lucide-vue-next';
import { FilePicker } from './FilePicker';
import { pid, ServiceError, spring } from '../api/spring';
import type { SceneDocument } from '../api/buildingGeometry';
import { applyStationEdits, saveStationEdits, stationAt, stationDraftMarker, stationEdits, type SceneSnapshot,
    type SectorEditField, type StationDraftMarker, type StationGroundPoint, type StationMapAction, type StationPositionField } from '../api/sceneStationEdit';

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
    mapEditable?: boolean;
    mapAction?: StationMapAction|null;
    pickingStation?: boolean;
    onPickStation?:(active:boolean)=>void;
    onDraftMarkers?:(markers:StationDraftMarker[])=>void;
    onStationFocus?:(id:string,open:boolean)=>void;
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
    const added=shallowRef<SceneDocument['baseStations']>([]);
    const addedIds=computed(()=>new Set(added.value.map(station=>station.id)));
    const focusedStation=ref('');
    const host=shallowRef<HTMLElement>();
    const saving = ref(false), conflict = ref(false), error = ref('');
    let mounted = true;
    onBeforeUnmount(() => { mounted = false; });
    const historical = computed(() => props.snapshot.version !== props.currentVersion);
    const editingDocument=computed(()=>{
        const document=base.value?.document;
        return document?{...document,baseStations:[...document.baseStations,...added.value]}:undefined;
    });
    const prepared = computed<{changed:boolean;document:SceneDocument}|{error:string}|undefined>(() => {
        if (!editingDocument.value || !editing.value) return undefined;
        try {
            const applied=applyStationEdits(editingDocument.value,editing.value);
            for(const station of applied.document.baseStations){
                if(!addedIds.value.has(station.id))continue;
                const name=station.name.trim();
                if(!name)throw Error(`请输入 ${station.id} 的基站名称。`);
                station.name=name;
            }
            return {...applied,changed:applied.changed||added.value.length>0};
        }
        catch (err) { return { error: (err as Error).message }; }
    });
    const markers=computed(()=>{
        const document=editingDocument.value, edits=editing.value;
        if(!props.mapEditable||!document||!edits)return [];
        return document.baseStations.flatMap((station,index)=>{
            const edit=edits[index];
            const preview=addedIds.value.has(station.id)||station.id===focusedStation.value
                ||Number(edit.xM)!==station.xM||Number(edit.yM)!==station.yM||Number(edit.heightM)!==station.heightM;
            const marker=preview?stationDraftMarker(document,edits,station.id):null;
            return marker?[marker]:[];
        });
    });
    watch(markers,value=>props.onDraftMarkers?.(value));
    const reset = () => {
        editing.value=null;base.value=undefined;added.value=[];focusedStation.value='';
        error.value='';conflict.value=false;props.onPickStation?.(false);
    };
    watch(() => [props.project, props.snapshot.id, props.snapshot.version], reset);
    function begin(stationId?:string) {
        if(historical.value||saving.value||conflict.value)return;
        props.onPickStation?.(false);
        if(editing.value){if(stationId)focusStation(stationId);return;}
        base.value = props.snapshot;
        editing.value = stationEdits(base.value.document);
        error.value = '';
        if(stationId)focusStation(stationId);
    }
    function focusStation(id:string) {
        focusedStation.value=id;
        void nextTick(()=>{
            const active=Array.from(host.value?.querySelectorAll<HTMLDetailsElement>('[data-station-id]')??[])
                .find(section=>section.dataset.stationId===id);
            if(!active)return;
            active.open=true;
            active.scrollIntoView?.({block:'nearest'});
            active.querySelector<HTMLInputElement>('input[type=number]')?.focus({preventScroll:true});
        });
    }
    function addAt(point:StationGroundPoint) {
        if(!props.pickingStation||historical.value||saving.value||conflict.value)return;
        try{
            const document=editingDocument.value??props.snapshot.document;
            if(document.baseStations.length>=500)return;
            const station=stationAt(document,point);
            if(!editing.value){base.value=props.snapshot;editing.value=stationEdits(document);}
            added.value=[...added.value,station];
            editing.value.push(...stationEdits({...document,baseStations:[station]}));
            error.value='';
            focusedStation.value=station.id;
            if(document.baseStations.length+1>=500)props.onPickStation?.(false);
        }catch(err){error.value=err instanceof Error?err.message:'新增基站失败';}
    }
    function removeStation(id:string,index:number) {
        if(!addedIds.value.has(id)||!editing.value)return;
        added.value=added.value.filter(station=>station.id!==id);
        editing.value.splice(index,1);
        if(focusedStation.value===id)focusedStation.value=added.value.at(-1)?.id??'';
        error.value='';
    }
    watch(()=>props.mapAction,action=>{
        if(!action||!props.mapEditable)return;
        if(action.kind==='add')addAt(action.point);
        else if((editingDocument.value??props.snapshot.document).baseStations.some(station=>station.id===action.id))
            begin(action.id);
    },{immediate:true});
    async function submit(e: Event) {
        e.preventDefault();
        const changes = prepared.value, original = base.value, project = props.project;
        if (!changes || !original || props.pickingStation || saving.value || historical.value || conflict.value) return;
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
    async function attachStations(file:File|null) {
        if(!file||saving.value||historical.value||conflict.value)return;
        const original=props.snapshot, project=props.project, root=pid(project);
        saving.value=true;error.value='';
        try{
            if(file.size<1||file.size>5_000_000)throw Error('基站文件必须为 1–5,000,000 字节');
            const form=new FormData();form.append('kind','BASE_STATIONS_XLSX');form.append('file',file);
            const asset=await spring<{id:string}>(root+'/assets',{method:'POST',body:form});
            const imported=await spring<{document:SceneSnapshot['document']}>(root+'/imports/base-stations/'+asset.id+'/preview',{
                method:'POST',body:JSON.stringify(original.document)
            });
            props.onSaved(project,await saveStationEdits(project,original.id,original.version,imported.document),mounted);
        }catch(err){
            if(err instanceof ServiceError&&err.code===409){conflict.value=true;error.value='区域已被更新，请重新载入当前版本后导入基站。';}
            else error.value=err instanceof Error?err.message:'基站导入失败';
        }finally{saving.value=false;}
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
        const formStations=(draft&&editingDocument.value?editingDocument.value:document).baseStations;
        return <section class="region-summary" ref={host}>
            <h3>{document.name}</h3>
            <p>显示版本 v{version} · {document.bounds.widthM.toFixed(0)} × {document.bounds.lengthM.toFixed(0)} 米</p>
            <h4>{document.cityMapRegion?'城市地图':'建筑数据'}</h4>
            {!buildingId.value ? <p>未关联建筑文件</p> : <>
                <p class="asset-filename">{asset.data?.filename ?? (asset.isPending ? '正在读取建筑文件…' : '建筑文件')}</p>
                {asset.data && <p>{(asset.data.byte_size / 1000000).toFixed(2)} MB · {document.geometrySettings?.inputCoordinates ?? 'WGS84'}</p>}
                {asset.error && <p role="alert">建筑文件信息加载失败 <button onClick={() => void asset.refetch()}>重试</button></p>}
            </>}
            <div class="station-heading" id="region-stations">
                <h4>基站数据</h4>
                {baseStations.length>0 && !draft && (historical.value
                    ? <button type="button" class="btn secondary" onClick={props.onOpenCurrent}>打开当前版本</button>
                    : <button type="button" class="btn secondary" disabled={saving.value} onClick={()=>begin()}><Pencil size={14}/>编辑基站</button>)}
                {props.mapEditable&&<button type="button" class="btn secondary" aria-pressed={!!props.pickingStation}
                    disabled={saving.value||conflict.value||(!props.pickingStation&&formStations.length>=500)}
                    onClick={()=>props.onPickStation?.(!props.pickingStation)}><MapPinPlus size={14}/>{props.pickingStation?'完成点选':'地图点选新增'}</button>}
            </div>
            <p>{baseStations.length} 个基站 · {baseStations.reduce((n, b) => n + b.sectors.length, 0)} 个扇区</p>
            {!!added.value.length&&<p>已点选 {added.value.length} 个待保存基站</p>}
            {props.pickingStation&&<p role="status">可在地图上连续点击，每点一处新增一个基站。</p>}
            {!baseStations.length&&!historical.value&&!draft&&<>
                <FilePicker label="导入基站" hint="无线覆盖与多机航迹规划需要基站 · XLSX" accept=".xlsx" file={null}
                    disabled={saving.value||conflict.value} resetAfterChange actionText={saving.value?'正在导入…':'选择基站文件'}
                    onChange={file=>void attachStations(file)}/>
                {error.value&&<p role="alert" class="live-error">{error.value}</p>}
                {conflict.value&&<button type="button" class="btn secondary" onClick={()=>{reset();props.onReload();}}>重新载入</button>}
            </>}
            <form class="station-config" onSubmit={submit} novalidate>
                <fieldset disabled={saving.value || historical.value && !!draft || conflict.value}>
                    {formStations.map((station, i) => <details key={station.id} data-station-id={station.id}
                        open={draft ? focusedStation.value ? station.id===focusedStation.value : i===0 : undefined}
                        onToggle={(e:Event)=>props.onStationFocus?.(station.id,(e.currentTarget as HTMLDetailsElement).open)}
                        data-station-draft={addedIds.value.has(station.id)?'true':undefined}>
                        <summary>{station.name || station.id} · {station.sectors.length} 扇区{addedIds.value.has(station.id)?' · 待保存':''}</summary>
                        <div class="station-details-body">
                            {draft&&addedIds.value.has(station.id)&&<>
                                <label class="station-param"><span>基站名称</span>
                                    <input value={station.name} maxlength={100} onInput={(e:Event)=>{
                                        const name=(e.target as HTMLInputElement).value;
                                        added.value=added.value.map(item=>item.id===station.id?{...item,name}:item);
                                    }}/></label>
                                <button type="button" class="btn secondary" onClick={()=>removeStation(station.id,i)}>移除</button>
                            </>}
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
                                    {sector.pattern==='OMNI' && <span>全向天线，不设下倾角</span>}</div>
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
                            : <button type="submit" class="btn primary" disabled={saving.value || props.pickingStation || !changes || ('changed' in changes && !changes.changed)}>
                                {saving.value ? '正在保存…' : '保存基站参数'}
                            </button>}
                    </div>
                </>}
            </form>
        </section>;
    };
}, { name: 'RegionSummary', props: ['project', 'snapshot', 'currentVersion', 'mapEditable', 'mapAction', 'pickingStation', 'onPickStation', 'onDraftMarkers', 'onStationFocus', 'onSaved', 'onOpenCurrent', 'onReload'], inheritAttrs: false });
