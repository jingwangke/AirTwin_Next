import { defineComponent, shallowRef, computed, reactive, onBeforeUnmount, watch } from 'vue';
import { useMutation } from '@tanstack/vue-query';
import { spring, pid, type Job } from '../api/spring';
import { inspectionAssignmentError, inspectionCapacityError, inspectionPlanningInput, inspectionPoints, parseInspectionMission, parseInspectionPoints, type InspectionMission, type InspectionTask, type NoFlyZone } from '../api/inspectionMission';
import { MAX_NO_FLY_ZONES, mergeNoFlyZones, noFlyZoneError, parseNoFlyZones } from '../api/noFlyZoneImport';
import { Plus, Upload } from 'lucide-vue-next';
import type { SceneDocument } from '../api/buildingGeometry';
import type { Position } from '../api/replay';

type AircraftDraft={start:string[];goal:string[]};
type BaseMode='auto'|'shared'|'file'|'separate';
const emptyAircraft=():AircraftDraft=>({start:['','',''],goal:['','','']});
const MAX_FLEET_DURATION_SECONDS=600;
export const TaskSetup = defineComponent((props: {
    project: string;
    scene: string;
    version: number;
    document: SceneDocument;
    kind: string;
    onPreview?: (mission: InspectionMission | null) => void;
    onSubmitted: (job: Job) => void;
}) => {
    const mission = shallowRef<InspectionMission|null>(null), importError=shallowRef(''), accepted=shallowRef(false);
    const autoAssign=shallowRef(true);
    const manualPoints=shallowRef<{id:string;xyz:string[];dwell:string}[]>([]);
    const pointEditorOpen=shallowRef(false);
    const pointsFilename=shallowRef('');
    const missionFileInput=shallowRef<HTMLInputElement|null>(null),pointsFileInput=shallowRef<HTMLInputElement|null>(null),importingTask=shallowRef(false);
    const tasks=shallowRef<AircraftDraft[]>([]);
    const baseMode=shallowRef<BaseMode>('auto');
    const baseDraft=shallowRef<string[]>(['','','']), launchInterval=shallowRef('12');
    const height=shallowRef('60'), speed=shallowRef('10'), step=shallowRef('25');
    const sharedBase=computed(()=>baseMode.value==='shared'?[baseDraft.value[0],baseDraft.value[1],baseDraft.value[2]||String(mission.value?.layers[0]??height.value)]:null);
    const zones=shallowRef<NoFlyZone[]>([]);
    const zoneFileInput=shallowRef<HTMLInputElement|null>(null), zoneImportError=shallowRef(''), importingZones=shallowRef(false);
    watch([mission,zones,autoAssign,manualPoints,tasks,baseMode,sharedBase,launchInterval],()=>{
        const noFlyZones=zones.value.filter(zone=>!noFlyZoneError(zone,props.document.bounds));
        const imported=mission.value;
        const pending=manualPoints.value.flatMap(p=>{
            const [x,y,z]=p.xyz.map(Number),b=props.document.bounds;
            if(p.xyz.some(v=>!v.trim())||![x,y,z].every(Number.isFinite)||x<0||x>b.widthM||y<0||y>b.lengthM||z<.1||z>b.maxAltitudeM)return [];
            return [{id:p.id,position:[x,y,z] as [number,number,number],dwellSeconds:Number(p.dwell)||0}];
        });
        props.onPreview?.(imported?{...imported,noFlyZones,...(autoAssign.value?{
            tasks:readFleetPreview(),unassignedWaypoints:inspectionPoints(imported),
        }:{})}:noFlyZones.length||pending.length?{name:'任务预览',tasks:[],unassignedWaypoints:pending,layers:[],boundary:[],options:{},warnings:[],noFlyZones}:null);
    });
    const zoneFields=[['xM','中心 X / 米'],['yM','中心 Y / 米'],['radiusM','半径 / 米'],['minAltitudeM','最低高度 / 米'],['maxAltitudeM','最高高度 / 米']] as const;
    const zoneError=computed(()=>{
        for(const [i,zone] of zones.value.entries()){
            const error=noFlyZoneError(zone,props.document.bounds);
            if(error)return `禁飞区 ${i+1}：${error}`;
        }
        return '';
    });
    async function importZoneFile(event:Event) {
        const input=event.target as HTMLInputElement, file=input.files?.[0];
        input.value='';
        if(!file||importingZones.value||submit.isPending)return;
        zoneImportError.value=''; importingZones.value=true;
        try {
            if(file.size>256*1024)throw Error('禁飞区文件不能超过 256 KB。');
            const imported=parseNoFlyZones(await file.text(),props.document.bounds);
            zones.value=mergeNoFlyZones(zones.value,imported);
        } catch(error){
            zoneImportError.value=error instanceof Error?error.message:'禁飞区导入失败。';
        } finally { importingZones.value=false; }
    }
    onBeforeUnmount(()=>props.onPreview?.(null));
    const importFile=async (event:Event,pointsOnly=false)=>{
        const input=event.target as HTMLInputElement,file=input.files?.[0];
        input.value='';
        if(!file||importingTask.value||submit.isPending)return;
        importError.value=''; importingTask.value=true;
        try {
            if(file.size>2*1024*1024)throw Error('文件不能超过 2 MB。');
            let raw:unknown;
            try {raw=JSON.parse((await file.text()).replace(/^\uFEFF/,''));}
            catch {throw Error('文件不是有效的 JSON。');}
            if(pointsOnly) {
                const points=parseInspectionPoints(raw,props.document);
                if(mission.value)clearMission();
                manualPoints.value=points.map(p=>({id:p.id,xyz:p.position.map(String),dwell:String(p.dwellSeconds)}));
                pointsFilename.value=file.name;
                pointEditorOpen.value=false;
                baseMode.value='auto';
            } else {
                const parsed=parseInspectionMission(raw,props.document);
                autoAssign.value=!!parsed.unassignedWaypoints||!inspectionAssignmentError(parsed);
                mission.value=parsed;
                accepted.value=false;
                manualPoints.value=[];pointsFilename.value='';
                tasks.value=parsed.tasks.map(t=>({start:t.start.map(String),goal:t.goal.map(String)}));
                baseMode.value=parsed.sharedDepot?'shared':'file';
                baseDraft.value=parsed.sharedDepot?.map(String)??['','',''];
                launchInterval.value=String(parsed.sharedDepot?(parsed.launchIntervalSeconds||12):(parsed.launchIntervalSeconds??0));
                setStep(String(parsed.options.gridResolutionM??25)); setHorizontal(String(parsed.options.horizontalSeparationM??5));setVertical(String(parsed.options.verticalSeparationM??3));setSinr(String(parsed.options.minSinrDb??-8));durationOverride.value=null;
            }
        }catch(e){importError.value=e instanceof Error?e.message:'导入失败。';}
        finally {importingTask.value=false;}
    };
    const root = computed(() => pid(props.project));
    const setHeight=(value:string)=>{height.value=value;}, setSpeed=(value:string)=>{speed.value=value;}, setStep=(value:string)=>{step.value=value;};
    const margin=shallowRef('2'), horizontal=shallowRef('5'), vertical=shallowRef('3'), sinr=shallowRef('-8');
    const setMargin=(value:string)=>{margin.value=value;}, setHorizontal=(value:string)=>{horizontal.value=value;}, setVertical=(value:string)=>{vertical.value=value;}, setSinr=(value:string)=>{sinr.value=value;};
    // Inspection sorties need time for multiple visits, dwell, detours and staggered departures.
    const durationOverride=shallowRef<string|null>(null);
    const duration=computed(()=>durationOverride.value??(mission.value||manualPoints.value.length?String(MAX_FLEET_DURATION_SECONDS):'300'));
    const setDuration=(value:string)=>{durationOverride.value=value;};
    const clearMission=()=>{
        mission.value=null;accepted.value=false;autoAssign.value=true;
        tasks.value=[];baseMode.value='auto';baseDraft.value=['','',''];launchInterval.value='12';
        setStep('25');setHorizontal('5');setVertical('3');setSinr('-8');durationOverride.value=null;
    };
    const fixed=computed(()=>!!mission.value&&!autoAssign.value);
    const pointCount=computed(()=>mission.value?inspectionPoints(mission.value).length:manualPoints.value.length);
    const aircraftCount=computed(()=>fixed.value?mission.value!.tasks.length:tasks.value.length);
    const setCount=(count:number)=>{
        tasks.value=Array.from({length:count},(_,i)=>tasks.value[i]??emptyAircraft());
    };
    const capacityError=computed(()=>!fixed.value&&aircraftCount.value?inspectionCapacityError(pointCount.value,aircraftCount.value):'');
    const blocker=computed(()=>{
        if(props.kind!=='FLEET_PLAN')return '';
        if(!aircraftCount.value)return '选择无人机数量后即可配置机队。';
        if(!fixed.value&&(sharedBase.value||baseMode.value==='auto')&&!pointCount.value)return '请导入或添加巡检点，或切换为分别设置起终点。';
        if(!fixed.value&&baseMode.value==='file'&&aircraftCount.value>(mission.value?.tasks.length??0))
            return '无人机数量超过文件内的基地数量，请切换为共享基地或减少无人机数量。';
        if(capacityError.value)return capacityError.value;
        if(zoneError.value)return zoneError.value;
        if(mission.value&&!accepted.value)return '请勾选“已核对地图点位及兼容提示”。';
        return '';
    });
    const number = (s: string, name: string, min: number, max: number) => {
        const n = Number(s);
        if (!s.trim() || !Number.isFinite(n) || n < min || n > max)
            throw new Error(`${name}需在 ${min}–${max} 范围内`);
        return n;
    };
    const readPosition=(values:string[],label:string,minAltitude=0):Position=>{
        const b=props.document.bounds;
        return values.map((value,i)=>number(value,`${label} ${'XYZ'[i]}`,i===2?minAltitude:0,[b.widthM,b.lengthM,b.maxAltitudeM][i])) as Position;
    };
    const readAircraft=(draft:AircraftDraft,i:number,interval:number,base:Position|null):InspectionTask=>{
        const uavId=`UAV${i+1}`;
        return {uavId,start:base??readPosition(draft.start,`${uavId} 起点`),goal:base??readPosition(draft.goal,`${uavId} 终点`),earliestDepartureSeconds:i*interval,waypoints:[]};
    };
    const activeDrafts=()=>baseMode.value==='file'
        ? (mission.value?.tasks??[]).slice(0,tasks.value.length).map(t=>({start:t.start.map(String),goal:t.goal.map(String)}))
        : tasks.value;
    const readFleetPreview=()=>baseMode.value==='auto'?[]:activeDrafts().flatMap((draft,i)=>{
        try{return [readAircraft(draft,i,0,sharedBase.value?readPosition(sharedBase.value,'共享基地',.1):null)];}
        catch{return [];}
    });
    const submit = reactive(useMutation({ mutationFn: async () => {
            let options: Record<string, unknown> = {};
            if (props.kind === 'FLEET_PLAN') {
                if(blocker.value)throw new Error(blocker.value);
                const imported=mission.value;
                const h = imported?.layers[0] ?? number(height.value, '飞行高度', .1, props.document.bounds.maxAltitudeM);
                const points=mission.value?[]:manualPoints.value.map(p=>({id:p.id,position:p.xyz.map((v,j)=>number(v,`${p.id} ${'XYZ'[j]}`,j===2?.1:0,[props.document.bounds.widthM,props.document.bounds.lengthM,props.document.bounds.maxAltitudeM][j])),dwellSeconds:number(p.dwell,`${p.id} 停留时间`,0,120)}));
                if(points.some(p=>!Number.isInteger(p.dwellSeconds)))throw Error('巡检点停留时间请输入整数秒。');
                const maxDuration=number(duration.value,'最大航程时间',1,MAX_FLEET_DURATION_SECONDS);
                if(!Number.isInteger(maxDuration))throw Error('最大航程时间请输入整数秒。');
                const base=!fixed.value&&sharedBase.value?readPosition(sharedBase.value,'共享基地',.1):null;
                const autoDepot=!fixed.value&&baseMode.value==='auto';
                const interval=autoDepot||base||imported&&!fixed.value?number(launchInterval.value,'起飞间隔',(base||autoDepot)&&aircraftCount.value>1?1:0,120):0;
                if(!Number.isInteger(interval))throw Error('起飞间隔请输入整数秒。');
                const fleet=autoDepot?[]:fixed.value?imported!.tasks:activeDrafts().map((t,i)=>readAircraft(t,i,interval,base));
                const departureDrafts=autoDepot?tasks.value.map((_,i)=>({uavId:`UAV${i+1}`,earliestDepartureSeconds:i*interval})):fleet;
                if(departureDrafts.some(t=>t.earliestDepartureSeconds>=maxDuration))throw Error('起飞时间须早于最大航程时间，请缩短起飞间隔或延长航程时间。');
                const layers=[...new Set([...(imported?.layers??[h]),...points.map(p=>p.position[2]),...fleet.flatMap(t=>[t.start[2],t.goal[2]].filter(z=>z>=.1))])].sort((a,b)=>a-b);
                if(layers.length>8)throw Error('飞行高度、起终点和巡检点高度合计不能超过 8 层。');
                const g = number(step.value, '规划网格', 2, 100);
                if ((Math.floor(props.document.bounds.widthM / g) + 1) * (Math.floor(props.document.bounds.lengthM / g) + 1) * layers.length > 100000)
                    throw new Error('规划网格超过10万个节点，请增大间距。');
                options={...imported?.options,altitudeLayersM:layers,gridResolutionM:g,speedMps:number(speed.value,'速度',.1,100),safetyMarginM:number(margin.value,'避障距离',0,100),horizontalSeparationM:number(horizontal.value,'水平间距',.1,100),verticalSeparationM:number(vertical.value,'垂直间距',.1,100),minSinrDb:number(sinr.value,'最低 SINR',-50,100),maxDurationSeconds:maxDuration,timeStepSeconds:1,tasks:fleet};
                if(imported&&!autoDepot)Object.assign(options,inspectionPlanningInput(imported,autoAssign.value,fleet));
                if(imported?.boundary.length)options.operationalBoundary=imported.boundary;
                if(autoDepot)Object.assign(options,{autoDepotHeightM:h,tasks:departureDrafts,unassignedWaypoints:imported?inspectionPoints(imported):points});
                else if(points.length)options.unassignedWaypoints=points;
                if(base||autoDepot)options.presenceMode='mission-active';
                options.noFlyZones=zones.value;
            }
            return spring<Job>(`${root.value}/jobs`, { method: 'POST', body: JSON.stringify({ sceneId: props.scene, sceneVersion: props.version, kind: props.kind, options, requestKey: crypto.randomUUID() }) });
        }, onSuccess: props.onSubmitted }));
    const field = (label: string, value: string, set: (s: string) => void) => <label>{label}<input type="number" step="any" value={value} onInput={(e:Event) => set((e.target as HTMLInputElement).value)}/></label>;
    const importMissionButton=()=> <button type="button" class="btn secondary fleet-setup-import" disabled={importingTask.value} onClick={()=>missionFileInput.value?.click()}>
        <Upload size={15}/>{mission.value?'更换完整任务':'导入完整任务'}
    </button>;
    const manualAssignment=()=> <div class="manual-assignment">
        <div class="fleet-setup-actions">
            <button type="button" class="btn secondary" onClick={()=>pointsFileInput.value?.click()} disabled={importingTask.value}><Upload size={15}/>导入巡检点</button>
            <button type="button" class="btn secondary" disabled={manualPoints.value.length>=32} onClick={()=>{
                if(!manualPoints.value.length)baseMode.value='auto';
                let next=1;
                while(manualPoints.value.some(p=>p.id===`P${next}`))next++;
                manualPoints.value=[...manualPoints.value,{id:`P${next}`,xyz:['','',height.value],dwell:'0'}];
                pointEditorOpen.value=true;
            }}><Plus size={15}/>添加巡检点</button>
            {importMissionButton()}
        </div>
        {pointsFilename.value&&<p class="fleet-setup-note">{pointsFilename.value}</p>}
        {manualPoints.value.length>0&&<details class="fleet-setup-disclosure point-drafts" open={pointEditorOpen.value} onToggle={(e:Event)=>{pointEditorOpen.value=(e.currentTarget as HTMLDetailsElement).open;}}><summary>编辑巡检点</summary>
        {manualPoints.value.map((p,i)=><fieldset key={p.id}><legend>{p.id}</legend><div class="fleet-setup-grid fleet-setup-grid--point">
            {p.xyz.map((value,j)=><label key={j}>{'XYZ'[j]} / 米<input type="number" step="any" value={value} onInput={(e:Event)=>{
                manualPoints.value=manualPoints.value.map((row,n)=>n===i?{...row,xyz:row.xyz.map((v,k)=>k===j?(e.target as HTMLInputElement).value:v)}:row);
            }}/></label>)}
            {field('停留 / 秒',p.dwell,value=>{manualPoints.value=manualPoints.value.map((row,n)=>n===i?{...row,dwell:value}:row);})}
        </div><button type="button" class="fleet-setup-text-action" onClick={()=>{manualPoints.value=manualPoints.value.filter((_,n)=>n!==i);if(!manualPoints.value.length)pointsFilename.value='';}}>移除巡检点</button></fieldset>)}</details>}
    </div>;
    const assignmentControls=(imported:InspectionMission)=>{
        return <section class="mission-assignment">
            <div class="fleet-setup-head"><b>{imported.name}</b><button type="button" class="fleet-setup-text-action" onClick={clearMission}>移除文件</button></div>
            <p class="fleet-setup-note">高度 {imported.layers.join(' / ')} 米</p>
            {!imported.unassignedWaypoints&&<label>分配方式<select value={autoAssign.value?'auto':'fixed'} onChange={(e:Event)=>{autoAssign.value=(e.target as HTMLSelectElement).value==='auto';}}>
                <option value="auto">自动分配与排序</option>
                <option value="fixed">使用文件内分配</option>
            </select></label>}
            {!autoAssign.value&&imported.tasks.map(t=><p key={t.uavId}>{t.uavId}：{t.waypoints.length?`基地 → ${t.waypoints.map(p=>p.id).join(' → ')} → 基地`:'无巡检点'}</p>)}
            <details><summary>导入检查</summary>{imported.warnings.map(w=><p key={w}>{w}</p>)}</details>
            <label class="fleet-setup-check"><input type="checkbox" checked={accepted.value} onChange={(e:Event)=>{accepted.value=(e.target as HTMLInputElement).checked;}}/>已核对地图点位及兼容提示</label>
        </section>;
    };
    const coordinates=(label:string,values:string[],update:(axis:number,value:string)=>void,ariaPrefix:string)=><div class="fleet-setup-coordinates">
        <span>{label}</span><div class="fleet-setup-grid">{values.map((v,j)=><input key={j} type="number" step="any" placeholder={'XYZ'[j]} aria-label={`${ariaPrefix} ${'XYZ'[j]}`} value={v} onInput={(e:Event)=>update(j,(e.target as HTMLInputElement).value)}/>)}</div>
    </div>;
    const fleetEditor=()=> <details class="fleet-setup-disclosure fleet-setup-section">
        <summary>机队设置{aircraftCount.value>0&&<span class="fleet-setup-count">{aircraftCount.value} 架</span>}</summary>
        <div class="fleet-setup-grid fleet-setup-grid--two">
            <label>无人机数量<select aria-label="无人机数量" disabled={fixed.value} value={String(aircraftCount.value)} onChange={(e:Event)=>setCount(Number((e.target as HTMLSelectElement).value))}>
                <option value="0">未添加</option>
                {Array.from({length:8},(_,i)=><option key={i+1} value={String(i+1)}>{i+1} 架</option>)}
            </select></label>
            {!fixed.value&&aircraftCount.value>0&&<label>起降方式<select value={baseMode.value} onChange={(e:Event)=>{
                baseMode.value=(e.target as HTMLSelectElement).value as BaseMode;
                if((baseMode.value==='shared'||baseMode.value==='auto')&&Number(launchInterval.value)===0)launchInterval.value='12';
            }}><option value="auto">自动选择基地</option><option value="shared">手动设置共享基地</option>{mission.value&&!mission.value.sharedDepot&&<option value="file">沿用文件基地</option>}<option value="separate">分别设置起终点</option></select></label>}
        </div>
        {fixed.value&&<p class="fleet-setup-note">按文件内分配执行；切换到自动分配可调整数量。</p>}
        {!fixed.value&&aircraftCount.value>0&&(sharedBase.value
            ? <>{coordinates('共享基地坐标（米）',sharedBase.value,(j,v)=>{baseDraft.value=baseDraft.value.map((x,k)=>k===j?v:x);},'基地')}{aircraftCount.value>1&&field('起飞间隔 / 秒',launchInterval.value,v=>{launchInterval.value=v;})}</>
            : <>{(mission.value||baseMode.value==='auto')&&aircraftCount.value>1&&field('起飞间隔 / 秒',launchInterval.value,v=>{launchInterval.value=v;})}
                {baseMode.value==='separate'&&tasks.value.map((t,i)=><details key={i} class="fleet-setup-disclosure aircraft-draft" open={aircraftCount.value===1?true:undefined}>
                    <summary><span>UAV{i+1}</span>{[...t.start,...t.goal].every(v=>v.trim())?<small>已填写</small>:<small>待填写</small>}</summary>
                    {(['start','goal'] as const).map(k=>coordinates(k==='start'?'起点（米）':'终点（米）',t[k],(j,v)=>{tasks.value=tasks.value.map((row,n)=>n===i?{...row,[k]:row[k].map((x,a)=>a===j?v:x)}:row);},`UAV${i+1} ${k}`))}
                </details>)}</>)}
    </details>;
    const zoneEditor=()=> <details class="fleet-setup-disclosure fleet-setup-section">
        <summary><span>禁飞区</span><small>{zones.value.length} 个</small></summary>
        <div class="no-fly-zone-actions">
            <input ref={zoneFileInput} type="file" accept=".json,application/json" aria-label="禁飞区 JSON 文件" hidden onChange={importZoneFile}/>
            <button class="btn secondary" type="button" disabled={submit.isPending||importingZones.value} onClick={()=>zoneFileInput.value?.click()}>
                <Upload size={15}/>{importingZones.value?'导入中…':'导入禁飞区'}
            </button>
            <button class="btn secondary" type="button" disabled={submit.isPending||importingZones.value||zones.value.length>=MAX_NO_FLY_ZONES} onClick={()=>zones.value=[...zones.value,{xM:props.document.bounds.widthM/2,yM:props.document.bounds.lengthM/2,radiusM:50,minAltitudeM:0,maxAltitudeM:props.document.bounds.maxAltitudeM}]}>＋ 添加禁飞区</button>
        </div>
        {zoneImportError.value&&<p role="alert" class="live-error">{zoneImportError.value}</p>}
        {zones.value.map((z,i)=><fieldset key={i}><legend>NFZ{i+1}</legend><div class="fleet-setup-grid fleet-setup-grid--two">
            {zoneFields.map(([key,label])=><label key={key}>{label}<input type="number" step="any" value={Number.isFinite(z[key])?z[key]:''} onInput={(e:Event)=>{
                const input=e.target as HTMLInputElement;
                zones.value=zones.value.map((row,n)=>n===i?{...row,[key]:input.valueAsNumber}:row);
            }}/></label>)}
        </div><button type="button" class="fleet-setup-text-action" onClick={()=>zones.value=zones.value.filter((_,n)=>n!==i)}>删除禁飞区</button></fieldset>)}
    </details>;
    return () => <form class={['task-setup',props.kind==='FLEET_PLAN'&&'fleet-setup']} onSubmit={(e:Event)=>{e.preventDefault();if(!submit.isPending&&!importingZones.value&&!importingTask.value&&!blocker.value)submit.mutate();}}>
        {props.kind==='VALIDATE_SCENE'?<p>校验当前区域 v{props.version} 的建筑解析与数据警告，无需填写计算参数。不是飞行安全认证。</p>:<>
            <details class="fleet-setup-disclosure fleet-setup-section">
                <summary>任务分配<span class="fleet-setup-count">{pointCount.value} 个巡检点</span></summary>
                <input ref={missionFileInput} type="file" accept=".json,application/json" aria-label="完整巡检任务 JSON" hidden onChange={(e:Event)=>void importFile(e)}/>
                <input ref={pointsFileInput} type="file" accept=".json,application/json" aria-label="巡检点 JSON" hidden onChange={(e:Event)=>void importFile(e,true)}/>
                {mission.value?<><div class="fleet-setup-actions">{importMissionButton()}</div>{assignmentControls(mission.value)}</>:manualAssignment()}
                {importError.value&&<p role="alert" class="live-error">{importError.value}</p>}
            </details>
            {fleetEditor()}
            <details class="fleet-setup-disclosure fleet-setup-section">
                <summary>飞行参数</summary>
                <div class={['fleet-setup-grid',mission.value&&'fleet-setup-grid--two']}>{!mission.value&&field('飞行高度 / 米',height.value,setHeight)}{field('速度 / m/s',speed.value,setSpeed)}{field('规划网格 / 米',step.value,setStep)}</div>
            </details>
            {zoneEditor()}
            <details class="fleet-setup-disclosure fleet-setup-section"><summary><span>安全与通信约束</span></summary><div class="fleet-setup-grid fleet-setup-grid--two">{field('建筑避障距离 / 米',margin.value,setMargin)}{field('水平机间距 / 米',horizontal.value,setHorizontal)}{field('垂直机间距 / 米',vertical.value,setVertical)}{field('最低 SINR / dB',sinr.value,setSinr)}{field('最大航程时间 / 秒',duration.value,setDuration)}</div></details>
        </>}
        {submit.error&&<p role="alert" class="live-error">{submit.error.message}</p>}
        {blocker.value&&<p role="status" class="fleet-setup-note">{blocker.value}</p>}
        <button class="btn primary" disabled={submit.isPending||importingZones.value||importingTask.value||!!blocker.value}>{submit.isPending?'提交中…':props.kind==='VALIDATE_SCENE'?'开始校验':!fixed.value&&pointCount.value>0?'分配并规划航迹':'生成航线'}</button>
    </form>;
}, { name: "TaskSetup", props: ["project", "scene", "version", "document", "kind", "onSubmitted", "onPreview"], inheritAttrs: false });
