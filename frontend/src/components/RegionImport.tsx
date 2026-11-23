import { computed, defineComponent, reactive, shallowRef, watch, onScopeDispose } from 'vue';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { MapPinPlus } from 'lucide-vue-next';
import { uploadProjectAsset,type ImportJob } from '../api/assetUpload';
import { AssetImportQueue } from './AssetImportQueue';
import { FilePicker } from './FilePicker';
import { pid, spring, type Page } from '../api/spring';
import type { SceneDocument } from '../api/buildingGeometry';
import { CITY_MAP_UPLOAD_BYTES, type CityMapInfo } from '../api/cityMapArchive';
import { CITY_MAP_BOUNDS, containsRegion, parseRegionFile, regionFrame, type GeographicBounds } from '../api/cityMapRegion';
import { applyStationEdits, stationAt, stationDraftMarker, stationEdits, type StationDraftMarker, type StationEdits, type StationGroundPoint, type SceneSnapshot } from '../api/sceneStationEdit';

interface Asset { id:string; filename:string; kind:string }
type RegionFrame=Pick<SceneDocument,'bounds'|'geometrySettings'>;
export type ImportStationMap={frame:SceneDocument['bounds'];markers:StationDraftMarker[]};
const sameBounds=(a:SceneDocument['bounds'],b:SceneDocument['bounds'])=>
    (Object.keys(a) as Array<keyof SceneDocument['bounds']>).every(key=>a[key]===b[key]);
type PickedStation={key:number;id:string;bounds:SceneDocument['bounds'];values:StationEdits[number]};
type BaseStation=SceneDocument['baseStations'][number];

function checkPickedStations(document:SceneDocument|null, drafts:PickedStation[]) {
    // Reserve preferred ids before resolving conflicts with retained stations so
    // removing or relocating a draft does not rename the others.
    const assigned=[...(document?.baseStations??[])], reserved=drafts.map(draft=>draft.id);
    return drafts.map(draft=>{
        let shape:BaseStation|undefined, marker:StationDraftMarker|null=null;
        try {
            if(!document||!sameBounds(document.bounds,draft.bounds))throw Error('仿真范围已改变，请重新点选或移除此基站。');
            shape=stationAt({...document,baseStations:assigned},{xM:0,yM:0},draft.id,reserved);
            assigned.push(shape);
            const stationDocument={...document,baseStations:[shape]};
            marker=stationDraftMarker(stationDocument,[draft.values],shape.id);
            const station=applyStationEdits(stationDocument,[draft.values]).document.baseStations[0];
            return {draft,shape,marker,station,error:''};
        }catch(error){return {draft,shape,marker,station:undefined,error:(error as Error).message};}
    });
}

export const RegionImport = defineComponent((props: {
    project:string;
    forCalculation?:boolean;
    scene?:string;
    version?:number;
    onMapSelected:(id:string)=>void;
    drawnRange?:GeographicBounds|null;
    pickingRange?:boolean;
    onPickRange:(active:boolean)=>void;
    currentDocument?:SceneDocument;
    stationPoint?:StationGroundPoint|null;
    pickingStation?:boolean;
    onPickStation?:(active:boolean)=>void;
    onStationMap?:(state:ImportStationMap|null)=>void;
    onClose:()=>void;
    onSaved:(id:string,snapshot:SceneSnapshot)=>void;
}) => {
    const uploadController=new AbortController();onScopeDispose(()=>uploadController.abort());
    const root=computed(()=>pid(props.project)), cache=useQueryClient();
    const mapMode=shallowRef<'city'|'legacy'>('city');
    const legacySource=shallowRef<'upload'|'existing'>('upload');
    const name=shallowRef(''), heightField=shallowRef(''), legacyAsset=shallowRef('');
    const building=shallowRef<File|null>(null), stations=shallowRef<File|null>(null);
    const pickedStations=shallowRef<PickedStation[]>([]), stationFeedback=shallowRef('');
    const openStationKey=shallowRef<number>(), repickKey=shallowRef<number>();
    let stationKey=0;
    const mapId=shallowRef(''), mapRegion=shallowRef(''), replace=shallowRef(false);
    const importedRange=shallowRef<GeographicBounds|null>(null);
    const regionError=shallowRef('');
    const scope=shallowRef<'whole'|'custom'|'preset'>('whole');
    const range=shallowRef<GeographicBounds|null>(null);
    const buildingUpload=shallowRef<{file:File;id:string}|null>(null);
    const stationUpload=shallowRef<{file:File;id:string}|null>(null);
    const replacing=computed(()=>!props.forCalculation&&replace.value&&!!props.scene&&!!props.version);
    const assetKey=['region-assets',props.project];
    const files=reactive(useQuery({
        queryKey:assetKey,
        queryFn:({signal})=>spring<Page<Asset>>(root.value+'/assets?size=100',{signal}),
        retry:false,
    }));
    const cityInfo=reactive(useQuery(computed(()=>{
        const id=mapId.value, projectPath=root.value;
        return {
            queryKey:['city-map-regions',props.project,id], enabled:mapMode.value==='city'&&!!id,
            queryFn:({signal}:{signal:AbortSignal})=>spring<CityMapInfo>(projectPath+'/imports/city-maps/'+encodeURIComponent(id)+'/regions',{signal}),
            retry:false,staleTime:Infinity,
        };
    })));
    const chosenRegion=computed(()=>cityInfo.data?.regions.find(region=>region.id===mapRegion.value));
    const reuseStations=computed(()=>mapMode.value==='city'&&replacing.value);
    const availableFrame=computed(()=>scope.value==='whole'?cityInfo.data?.extent:range.value);
    const selectedMeters=computed(()=>availableFrame.value?regionFrame(availableFrame.value):null);
    const overSceneLimit=computed(()=>!!selectedMeters.value&&(selectedMeters.value.widthM>100_000||selectedMeters.value.lengthM>100_000));
    const validFrame=computed(()=>!!cityInfo.data?.extent&&!!availableFrame.value&&!overSceneLimit.value&&containsRegion(cityInfo.data.extent,availableFrame.value));
    const presetFrame=reactive(useQuery(computed(()=>{
        const id=mapId.value, region=chosenRegion.value?.id, projectPath=root.value;
        return {queryKey:['city-map-region-frame',props.project,id,region],
            enabled:mapMode.value==='city'&&scope.value==='preset'&&!!region,
            queryFn:({signal}:{signal:AbortSignal})=>spring<RegionFrame>(projectPath+'/imports/buildings/'+encodeURIComponent(id)+'/preview?'+new URLSearchParams({region:region??''}),{signal}),
            retry:false,staleTime:Infinity};
    })));
    const siteFrame=computed(()=>mapMode.value!=='city'?null:scope.value==='preset'?presetFrame.data?.bounds??null:validFrame.value?selectedMeters.value:null);
    const reusableCells=computed(()=>replacing.value&&props.currentDocument&&siteFrame.value&&sameBounds(siteFrame.value,props.currentDocument.bounds)
        ?props.currentDocument.baseStations:[]);
    const pickDocument=computed<SceneDocument|null>(()=>siteFrame.value?{name:'',bounds:siteFrame.value,baseStations:reusableCells.value}:null);
    const checkedStations=computed(()=>checkPickedStations(pickDocument.value,pickedStations.value));
    const atStationLimit=computed(()=>reusableCells.value.length+pickedStations.value.length>=500);
    watch([siteFrame,checkedStations],([frame,entries])=>props.onStationMap?.(frame?{frame,markers:entries.flatMap(entry=>entry.marker?[entry.marker]:[])}:null),{immediate:true});
    watch(()=>props.pickingStation,active=>{if(!active){repickKey.value=undefined;stationFeedback.value='';}});
    watch(siteFrame,(frame,previous)=>{
        if(!frame||!previous||!sameBounds(frame,previous))props.onPickStation?.(false);
    });
    watch(()=>props.stationPoint,point=>{
        const document=pickDocument.value;
        const current=pickedStations.value.find(draft=>draft.key===repickKey.value);
        if(!point||!props.pickingStation||!document||stations.value||(!current&&atStationLimit.value))return;
        const {bounds}=document, e=1e-6;
        if(point.xM < -e || point.yM < -e || point.xM > bounds.widthM+e || point.yM > bounds.lengthM+e){
            stationFeedback.value='请点击所选仿真范围内的位置。';return;
        }
        // Relocating at capacity is still allowed: only its coordinates are used.
        const station=stationAt(current?{...document,baseStations:[]}:document,point,current?.id,pickedStations.value.map(draft=>draft.id));
        const [values]=stationEdits({...document,baseStations:[station]});
        if(current){
            values.heightM=current.values.heightM;values.sectors=current.values.sectors;
            pickedStations.value=pickedStations.value.map(draft=>draft===current?{...current,bounds,values}:draft);
            openStationKey.value=current.key;
            props.onPickStation?.(false);
        }else{
            const key=++stationKey;
            pickedStations.value=[...pickedStations.value,{key,id:station.id,bounds,values}];
            openStationKey.value=key;
            if(atStationLimit.value)props.onPickStation?.(false);
        }
        stationFeedback.value='';save.reset();
    });
    function changeStation(key:number, update:(values:StationEdits[number])=>StationEdits[number]) {
        pickedStations.value=pickedStations.value.map(draft=>draft.key===key?{...draft,values:update(draft.values)}:draft);save.reset();
    }
    function removeStation(key:number) {
        pickedStations.value=pickedStations.value.filter(draft=>draft.key!==key);
        if(repickKey.value===key)props.onPickStation?.(false);
        save.reset();
    }

    function selectMap(id:string) {
        mapId.value=id;mapRegion.value='';scope.value='whole';name.value='';range.value=null;importedRange.value=null;regionError.value='';save.reset();
        pickedStations.value=[];stationFeedback.value='';repickKey.value=undefined;
        props.onMapSelected(id);
    }
    watch(()=>props.drawnRange,value=>{
        if(!value)return;
        if(!cityInfo.data?.extent||!containsRegion(cityInfo.data.extent,value)){
            regionError.value='框选范围必须在地图覆盖内，宽和长至少 10 米';
            return;
        }
        range.value=value;importedRange.value=null;scope.value='custom';regionError.value='';save.reset();
    });
    function chooseMode(mode:'city'|'legacy') {
        mapMode.value=mode;save.reset();
        pickedStations.value=[];stationFeedback.value='';repickKey.value=undefined;
        props.onMapSelected(mode==='city'?mapId.value:'');
    }
    async function importRange(file:File|null) {
        if(!file)return;
        regionError.value='';
        const readingMap=mapId.value;
        try {
            if(file.size>100_000)throw Error('区域范围文件最多 100 KB');
            const selected=parseRegionFile(await file.text());
            if(readingMap!==mapId.value||mapMode.value!=='city')return;
            if(!cityInfo.data?.extent||!containsRegion(cityInfo.data.extent,selected.range))throw Error('导入范围必须在地图覆盖内，宽和长至少 10 米');
            props.onPickRange(false);scope.value='custom';range.value=selected.range;importedRange.value=selected.range;
            if(selected.name)name.value=selected.name;
            save.reset();
        }catch(error){
            if(readingMap===mapId.value)regionError.value=error instanceof Error?error.message:'范围文件读取失败';
        }
    }
    async function upload(file:File,kind:string):Promise<Asset> {
        const city=kind==='CITY_MAP_ZIP';
        if(file.size<1||file.size>(city?CITY_MAP_UPLOAD_BYTES:5_000_000))throw Error(city?'城市地图 ZIP 最大 350 MB':'单个文件必须为 1–5,000,000 字节');
        const body=new FormData();
        body.append('kind',kind);
        body.append('file',file);
        return uploadProjectAsset<Asset>(props.project,file,kind,uploadController.signal,job=>cache.setQueryData<ImportJob[]>(['asset-imports',props.project],old=>[job,...(old??[]).filter(item=>item.id!==job.id)]));
    }
    const mapUpload=reactive(useMutation({
        mutationFn:(file:File)=>upload(file,'CITY_MAP_ZIP'),
        onSuccess:async saved=>{
            await cache.cancelQueries({queryKey:assetKey});
            cache.setQueryData<Page<Asset>>(assetKey,old=>({
                rows:[saved,...(old?.rows??[]).filter(asset=>asset.id!==saved.id)].slice(0,100),
                total:(old?.total??0)+(old?.rows.some(asset=>asset.id===saved.id)?0:1),
            }));
            selectMap(saved.id);
            void cache.invalidateQueries({queryKey:assetKey});
        }
    }));
    function uploadMap(file:File|null) {
        if(!file)return;
        save.reset();mapUpload.mutate(file);
    }

    const save=reactive(useMutation({mutationFn:async()=>{
        const city=mapMode.value==='city', region=city&&scope.value==='preset'?chosenRegion.value:undefined;
        const stationFile=stations.value, buildingFile=building.value, replaceCurrent=replacing.value;
        const manualStations=pickedStations.value;
        const issue=checkedStations.value.find(entry=>entry.error);
        if(issue)throw Error(issue.error);
        const regionName=name.value.trim()||(city?(region?.name??(scope.value==='whole'?cityInfo.data?.name??'城市地图':'自定义仿真区域')):'');
        const projectPath=root.value, mapFrame=city&&!region?availableFrame.value:null;
        if(city&&(!mapId.value||!(scope.value==='preset'?region:mapFrame&&validFrame.value)))throw Error('请先导入地图并设置有效仿真范围');
        if(!city&&!regionName)throw Error('请填写区域名称');
        if(!city&&(legacySource.value==='upload'?!buildingFile:!legacyAsset.value))throw Error('请选择建筑 GeoJSON 或已有建筑文件');

        let assetId=city?mapId.value:legacyAsset.value;
        if(!city&&legacySource.value==='upload'&&buildingFile) {
            const cached=buildingUpload.value;
            assetId=cached?.file===buildingFile?cached.id:(await upload(buildingFile,'BUILDINGS_GEOJSON')).id;
            buildingUpload.value={file:buildingFile,id:assetId};
        }
        const query=new URLSearchParams(region?{region:region.id}:{heightField:heightField.value});
        const frame=mapFrame?{bounds:regionFrame(mapFrame),geometrySettings:{inputCoordinates:'WGS84',heightField:'height_m'}}
            :region&&presetFrame.data?presetFrame.data:await spring<RegionFrame>(projectPath+'/imports/buildings/'+encodeURIComponent(assetId)+'/preview?'+query);
        let document:SceneDocument={name:regionName,description:'',bounds:frame.bounds,baseStations:[],
            buildingAssetId:assetId,geometrySettings:frame.geometrySettings,cityMapRegion:city?region?.id??CITY_MAP_BOUNDS:undefined};
        const scenePath=projectPath+'/scenes';
        const currentPath=scenePath+'/'+encodeURIComponent(props.scene??'');
        if(stationFile) {
            const cached=stationUpload.value;
            const id=cached?.file===stationFile?cached.id:(await upload(stationFile,'BASE_STATIONS_XLSX')).id;
            stationUpload.value={file:stationFile,id};
            const imported=await spring<{document:SceneDocument}>(projectPath+'/imports/base-stations/'+id+'/preview',{
                method:'POST',body:JSON.stringify(document)
            });
            document=imported.document;
        } else if(replaceCurrent) {
            const previous=await spring<{document:SceneDocument}>(currentPath+'?version='+props.version);
            if(!sameBounds(frame.bounds,previous.document.bounds)){
                if(previous.document.baseStations.length)throw Error('新范围的坐标原点或尺寸已改变。请导入适用的基站，或取消“更新当前区域”并单独保存为新区域。');
            }else document={...document,description:previous.document.description,baseStations:previous.document.baseStations};
        }
        if(manualStations.length){
            const merged=checkPickedStations(document,manualStations).map(entry=>{
                if(!entry.station)throw Error(entry.error);
                return entry.station;
            });
            document={...document,baseStations:[...document.baseStations,...merged]};
        }
        return replaceCurrent
            ? spring<SceneSnapshot>(currentPath,{method:'PUT',body:JSON.stringify({expectedVersion:props.version,document})})
            : spring<SceneSnapshot>(scenePath,{method:'POST',body:JSON.stringify(document)});
    },onSuccess:saved=>{
        void cache.invalidateQueries({queryKey:['live-scenes',props.project]});
        void cache.invalidateQueries({queryKey:['live-scene',props.project]});
        void cache.invalidateQueries({queryKey:assetKey});
        props.onSaved(saved.id,saved);
    }}));
    const busy=computed(()=>mapUpload.isPending||save.isPending);
    const ready=computed(()=>mapMode.value==='city'?(scope.value==='preset'?!!chosenRegion.value:validFrame.value):
        !!name.value.trim()&&(legacySource.value==='upload'?!!building.value:!!legacyAsset.value));
    const error=computed(()=>save.error||files.error||(mapMode.value==='city'&&(mapUpload.error||cityInfo.error)));
    let initializedMap=false;
    watch(()=>files.data,data=>{
        if(initializedMap||!data)return;
        initializedMap=true;
        const maps=data.rows.filter(asset=>asset.kind==='CITY_MAP_ZIP');
        if(maps.length===1&&!mapId.value&&!mapUpload.isPending&&mapMode.value==='city')selectMap(maps[0].id);
    },{immediate:true});
    return ()=> <section class="region-import-wizard">
        <h3>地图与仿真区域</h3>
        <AssetImportQueue project={props.project} onReady={id=>{void files.refetch();selectMap(id);}}/>
        <fieldset class="region-import-fields" disabled={busy.value}>
            <div class="source-switch" role="group" aria-label="地图来源">
                <button type="button" aria-pressed={mapMode.value==='city'} onClick={()=>chooseMode('city')}>城市地图</button>
                <button type="button" aria-pressed={mapMode.value==='legacy'} onClick={()=>chooseMode('legacy')}>独立建筑文件</button>
            </div>
            {mapMode.value==='city'?<>
                <div class="field-section-title">城市地图</div>
                <FilePicker label="城市地图包" hint="AirTwin 地图或原版广州全景 ZIP · 最大 350 MB" accept=".zip" file={null}
                    actionText={mapUpload.isPending?'正在导入地图…':mapId.value?'导入其他地图':'选择并导入地图'}
                    resetAfterChange onChange={uploadMap}/>
                {(mapId.value||files.data?.rows.some(a=>a.kind==='CITY_MAP_ZIP'))&&<label>项目地图
                    <select value={mapId.value} onChange={(e:Event)=>{
                        mapUpload.reset();selectMap((e.target as HTMLSelectElement).value);
                    }}>
                        <option value="">选择已导入地图</option>
                        {files.data?.rows.filter(a=>a.kind==='CITY_MAP_ZIP').map(a=><option key={a.id} value={a.id}>{a.filename}</option>)}
                    </select></label>}
                <div class="field-section-title">仿真范围</div>
                <label>范围来源<select aria-label="地图内仿真区域" value={scope.value==='preset'?mapRegion.value:scope.value==='custom'?'_custom':'_whole'} disabled={!cityInfo.data} onChange={(e:Event)=>{
                    const value=(e.target as HTMLSelectElement).value;props.onPickRange(false);
                    scope.value=value==='_whole'?'whole':value==='_custom'?'custom':'preset';
                    mapRegion.value=scope.value==='preset'?value:'';regionError.value='';save.reset();
                }}>
                    <option value="_whole">{cityInfo.isFetching?'正在读取地图范围…':'整张地图'}</option>
                    {range.value&&<option value="_custom">自定义范围</option>}
                    {!!cityInfo.data?.regions.length&&<optgroup label="地图包预设（可选）">
                        {cityInfo.data.regions.map(region=><option key={region.id} value={region.id}>{region.name}</option>)}
                    </optgroup>}
                </select></label>
                <button type="button" class="btn secondary" disabled={!cityInfo.data} aria-pressed={!!props.pickingRange}
                    onClick={()=>{regionError.value='';props.onPickRange(!props.pickingRange);}}>{props.pickingRange?'取消框选':'在地图上框选'}</button>
                {props.pickingRange&&<small role="status">在中间地图按住左键拖动，框选仿真范围。</small>}
                {cityInfo.data&&<FilePicker label="导入范围" hint="WGS84 矩形 · JSON 或 GeoJSON" accept=".json,.geojson" file={null}
                    actionText="选择范围文件" resetAfterChange onChange={file=>void importRange(file)}/>}
                {scope.value!=='preset'&&selectedMeters.value&&<small>{importedRange.value===range.value&&scope.value==='custom'?'导入范围 · ':''}{Math.round(selectedMeters.value.widthM)} × {Math.round(selectedMeters.value.lengthM)} 米</small>}
                {scope.value!=='preset'&&overSceneLimit.value&&<small>已可浏览全景。请框选或导入较小的仿真范围，再保存区域并计算。</small>}
                {regionError.value&&<p role="alert" class="live-error">{regionError.value}</p>}
                <label>区域名称（可选）<input value={name.value} maxlength={100} placeholder={chosenRegion.value?.name??'留空时自动命名'}
                    onInput={(e:Event)=>{name.value=(e.target as HTMLInputElement).value;save.reset();}}/></label>
            </>:<>
                <div class="field-section-title">建筑数据</div>
                <label>区域名称<input placeholder="例如：华工五山校区" maxlength={100} value={name.value} onInput={(e:Event)=>{
                    name.value=(e.target as HTMLInputElement).value;save.reset();
                }}/></label>
                <div class="source-switch" role="group" aria-label="建筑来源">
                    <button type="button" aria-pressed={legacySource.value==='upload'} onClick={()=>{legacySource.value='upload';save.reset();}}>上传文件</button>
                    <button type="button" aria-pressed={legacySource.value==='existing'} onClick={()=>{legacySource.value='existing';save.reset();}}>已有文件</button>
                </div>
                {legacySource.value==='upload'
                    ?<FilePicker label="建筑文件" hint="WGS84 GeoJSON · 最大 5 MB" accept=".geojson,.json" file={building.value} onChange={file=>{building.value=file;save.reset();}}/>
                    :<label>已上传建筑<select value={legacyAsset.value} onChange={(e:Event)=>{
                        legacyAsset.value=(e.target as HTMLSelectElement).value;save.reset();
                    }}><option value="">选择文件</option>{files.data?.rows.filter(a=>a.kind==='BUILDINGS_GEOJSON').map(a=><option key={a.id} value={a.id}>{a.filename}</option>)}</select></label>}
                <details class="import-options"><summary>解析选项</summary><label>建筑高度字段<input placeholder="自动识别 Height、height_m" value={heightField.value}
                    onInput={(e:Event)=>{heightField.value=(e.target as HTMLInputElement).value;save.reset();}}/></label></details>
            </>}
            <div class="field-section-title">基站数据</div>
            {mapMode.value==='city'&&<>
                <button type="button" class="btn secondary" aria-pressed={!!props.pickingStation}
                    disabled={!siteFrame.value||!!stations.value||(!props.pickingStation&&atStationLimit.value)}
                    onClick={()=>{stationFeedback.value='';props.onPickStation?.(!props.pickingStation);}}>
                    <MapPinPlus size={14}/>{props.pickingStation?(repickKey.value===undefined?'完成点选':'取消重新点选'):'地图点选新增'}
                </button>
                {props.pickingStation&&<small role="status">{repickKey.value===undefined?'可在仿真范围内连续点击，每点一处新增一个基站。':'点击地图中的新位置，仅更新此基站的 X/Y。'}</small>}
                {presetFrame.isError&&scope.value==='preset'&&<small role="alert">预设区域坐标读取失败。 <button type="button" onClick={()=>void presetFrame.refetch()}>重试</button></small>}
                {stationFeedback.value&&props.pickingStation&&<p class="live-error" role="alert">{stationFeedback.value}</p>}
                {!!pickedStations.value.length&&<small>已点选 {pickedStations.value.length} 个基站，随仿真区域一并保存。若要改用基站文件，请先移除点选基站。</small>}
                {checkedStations.value.map(({draft,shape,error})=><details key={draft.key} open={openStationKey.value===draft.key||!!error}
                    class="station-position imported-station-draft" data-station-id={shape?.id??draft.id}>
                    <summary>点选基站 {shape?.id??draft.id}</summary>
                    <div class="station-param-grid">{(['xM','yM','heightM'] as const).map((field,index)=><label key={field} class="station-param">
                        {['X（向东）/ m','Y（向北）/ m','高度（Z）/ m'][index]}
                        <input type="number" step="any" value={draft.values[field]}
                            onInput={(e:Event)=>changeStation(draft.key,values=>({...values,[field]:(e.target as HTMLInputElement).value}))}/>
                    </label>)}</div>
                    {shape?.sectors[0]?.pattern!=='OMNI'?<div class="station-param-grid">
                        {(['azimuthDeg','mechanicalTiltDeg','electricalTiltDeg'] as const).map((field,index)=><label key={field} class="station-param">
                            {['方位角 / °','机械下倾角 / °','电子下倾角 / °'][index]}
                            <input type="number" step="any" value={draft.values.sectors[0][field]}
                                disabled={field==='electricalTiltDeg'&&shape?.sectors[0]?.txPorts===1&&Number(draft.values.sectors[0][field])===0}
                                onInput={(e:Event)=>changeStation(draft.key,values=>({...values,sectors:[{...values.sectors[0],
                                    [field]:(e.target as HTMLInputElement).value}]}))}/>
                        </label>)}
                    </div>:<small>全向天线，不设角度。</small>}
                    {error&&<p class="live-error" role="alert">{error}</p>}
                    <div class="station-edit-actions">
                        <button type="button" class="btn secondary" onClick={()=>{repickKey.value=draft.key;stationFeedback.value='';props.onPickStation?.(true);}}
                            disabled={!siteFrame.value||!!props.pickingStation}>重新点选</button>
                        <button type="button" class="btn secondary" onClick={()=>removeStation(draft.key)}>移除</button>
                    </div>
                </details>)}
            </>}
            <FilePicker label="基站文件" hint="Excel 工作簿 · .xlsx · 最大 5 MB" accept=".xlsx" file={stations.value}
                disabled={!!pickedStations.value.length} onChange={file=>{stations.value=file;props.onPickStation?.(false);save.reset();}}/>
            {mapMode.value==='city'&&stations.value&&<button type="button" class="btn secondary" onClick={()=>{stations.value=null;save.reset();}}>移除基站文件</button>}
            {props.scene&&!props.forCalculation&&<label><span><input type="checkbox" checked={replace.value} onChange={(e:Event)=>{
                replace.value=(e.target as HTMLInputElement).checked;save.reset();
            }}/> 更新当前区域，保留历史计算</span></label>}
            {reuseStations.value&&<small>区域原点和范围一致时，不选择文件可沿用当前基站。</small>}
            {!replacing.value&&!stations.value&&!pickedStations.value.length&&<small>可先保存区域；无线覆盖和多机航迹规划需要先配置基站。</small>}
            {replacing.value&&<small>保存将生成新区域版本，历史计算仍关联原版本。</small>}
        </fieldset>
        {error.value&&<p role="alert" class="live-error">{error.value instanceof Error?error.value.message:'导入失败'}</p>}
        <div class="live-actions"><button type="button" class="btn secondary" disabled={save.isPending} onClick={props.onClose}>{mapUpload.isPending?'返回':'取消'}</button>
            <button type="button" class="btn primary" disabled={busy.value||!ready.value||!!props.pickingRange||!!props.pickingStation||checkedStations.value.some(entry=>!!entry.error)}
                onClick={()=>save.mutate()}>{save.isPending?'正在保存…':props.forCalculation?'保存区域并继续配置':'保存仿真区域'}</button></div>
    </section>;
},{name:'RegionImport',props:['project','forCalculation','scene','version','onMapSelected','drawnRange','pickingRange','onPickRange','currentDocument','stationPoint',
    'pickingStation','onPickStation','onStationMap','onClose','onSaved'],inheritAttrs:false});
