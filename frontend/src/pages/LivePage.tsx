import { AppDialog, confirmDialog } from '../components/AppDialog';
import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, provide, watch, nextTick, type VNodeChild } from 'vue';
import { liveDarkKey } from '../composables/liveTheme';
import { watchLifecycle } from '../composables/lifecycle';
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { spring, login, logout, pid, active, states, type Captcha, type Job, type Page, type Project, type Scene } from '../api/spring';
import { groupJobRecords, jobVersionLabel, recordIdOf } from '../api/jobRecords';
import { initialProject, initialCalculation, rememberCalculation } from '../api/workbenchHistory';
import type { GeographicBounds } from '../api/cityMapRegion';
import type { StationDraftMarker, StationGroundPoint, StationMapAction } from '../api/sceneStationEdit';
import { formatJobTime } from '../api/jobTime';
import { canOperate, operation } from '../api/permissions';
import { LoginArtwork } from '../components/LoginArtwork';
import { AirTwinEmblem } from '../components/AirTwinEmblem';
import { useJobEvents } from '../api/useJobEvents';
import { FleetContinuation } from '../components/FleetContinuation';
import { FleetMonitor } from '../components/FleetMonitor';
import { replanSecond } from '../api/fleetTelemetry';
import { tracksFrom } from '../api/replay';
import type { FleetInput } from '../api/fleetContinuation';
import { JobExport } from '../components/JobExport';
import { JobOutcome } from '../components/JobOutcome';
import { RadioResult, type ActiveRadioLayer } from '../components/RadioResult';
import { RadioMetricLegend, RadioMetricSelect } from '../components/RadioMetricControls';
import type { RadioMetric } from '../api/radioMetrics';
import type { RadioOverlayShape } from '../components/RadioOverlay';
import { overlayFits } from '../api/radioOverlayGeometry';
import { fleetRadioPresentation } from '../api/fleetRadioPresentation';
import { useFleetRadioSource } from '../composables/fleetRadioSource';
import { FleetResultContext } from '../components/FleetResultContext';
import { useSceneBuildings } from '../composables/sceneBuildings';
import { JobRecord } from '../components/JobRecord';
import { BuildingAssets } from '../components/BuildingAssets';
import { RegionSummary } from '../components/RegionSummary';
import type { SceneSnapshot } from '../api/sceneStationEdit';
import { RegionImport, type ImportStationMap } from '../components/RegionImport';

import type { InspectionMission } from '../api/inspectionMission';
import { NewCalculationDialog, calculationKinds, type CalculationKind } from '../components/NewCalculationDialog';
import { SavedTaskSetup } from '../components/SavedTaskSetup';
import { Navigation2, Sparkles, Layers, Map, Plus, RefreshCw, LogOut, Moon, Sun, FolderOpen, Trash2, Square, SlidersHorizontal, ChartNoAxesColumnIncreasing, X, PanelLeft, PanelRight, Check } from "lucide-vue-next";
import './live.css';
import './workbench.css';
import './flightHeader.css';
const BuildingScene = defineAsyncComponent(() => import('../components/BuildingScene'));
const AgentPanel = defineAsyncComponent(() => import('../components/AgentPanel').then(module=>module.AgentPanel));
const CityMapPreview=defineAsyncComponent(()=>import('../components/CityMapPreview').then(module=>module.CityMapPreview));
const taskNames: Record<string, string> = { RADIO_MAP: '无线覆盖', FLEET_PLAN: '航线规划', VALIDATE_SCENE: '区域校验' };
const message = (e: unknown) => e instanceof Error ? e.message : '操作失败';
const Feedback = defineComponent((props: {
    error: unknown;
}, { slots }) => {
    return () => {
        return props.error ? <p role="alert" class="live-error">{message(props.error)}</p> : null;
    };
}, { name: "Feedback", props: ["error"], inheritAttrs: false });
function ThemeToggle({ dark, onToggle }: { dark: boolean; onToggle: () => void }) {
    const label=dark?'切换浅色主题':'切换深色主题';
    return <button type="button" class="btn secondary theme-toggle" aria-label={label} title={label} onClick={onToggle}>
        {dark?<Sun size={16} aria-hidden="true"/>:<Moon size={16} aria-hidden="true"/>}
    </button>;
}
export const LivePage = defineComponent((props: {}, { slots }) => {
    const signedIn = shallowRef(false), setSignedIn = (next: typeof signedIn.value | ((previous: typeof signedIn.value) => typeof signedIn.value)) => { signedIn.value = typeof next === "function" ? (next as (previous: typeof signedIn.value) => typeof signedIn.value)(signedIn.value) : next; };
    const dark = shallowRef(true);
    const toggleTheme=()=>{dark.value=!dark.value;};
    provide(liveDarkKey,dark);
    const cache = useQueryClient();
    watchLifecycle(() => { const end = () => { setSignedIn(false); cache.clear(); }; window.addEventListener('airtwin-signout', end); return () => window.removeEventListener('airtwin-signout', end); }, () => [cache]);
    return () => {
        return <div class="live-theme" data-theme={dark.value?'dark':'light'}><AppDialog />
            {signedIn.value?<LiveWorkspace dark={dark.value} onToggleTheme={toggleTheme}/>
                :<Login dark={dark.value} onToggleTheme={toggleTheme} onLogin={()=>setSignedIn(true)}/>}
        </div>;
    };
}, { name: "LivePage", props: [], inheritAttrs: false });
const Login = defineComponent((props: {
    onLogin: () => void;
    dark: boolean;
    onToggleTheme: () => void;
}, { slots }) => {
    const username = shallowRef(''), setUsername = (next: typeof username.value | ((previous: typeof username.value) => typeof username.value)) => { username.value = typeof next === "function" ? (next as (previous: typeof username.value) => typeof username.value)(username.value) : next; }, password = shallowRef(''), setPassword = (next: typeof password.value | ((previous: typeof password.value) => typeof password.value)) => { password.value = typeof next === "function" ? (next as (previous: typeof password.value) => typeof password.value)(password.value) : next; }, code = shallowRef(''), setCode = (next: typeof code.value | ((previous: typeof code.value) => typeof code.value)) => { code.value = typeof next === "function" ? (next as (previous: typeof code.value) => typeof code.value)(code.value) : next; };
    const captcha = reactive(useQuery(computed(() => ({ queryKey: ['live-captcha'], queryFn: ({ signal }: {
            signal: AbortSignal;
        }) => spring<Captcha>('/captchaImage', { signal }), retry: false, staleTime: 0 }))));
    const submit = reactive(useMutation({ mutationFn: () => login(username.value, password.value, code.value, captcha.data?.uuid ?? ''), onSuccess: () => { setPassword(''); props.onLogin(); }, onError: () => { setCode(''); void captcha.refetch(); } }));
    return () => <main class="page-state live-login login-portal">
        <LoginArtwork/>
        <div class="login-form-wrap">
            <ThemeToggle dark={props.dark} onToggle={props.onToggleTheme}/>
            <form class="state-card live-form" onSubmit={(event:Event)=>{
                event.preventDefault();
                if(!submit.isPending)submit.mutate();
            }}>
                <header class="login-form-heading">
                    <div class="login-mark"><AirTwinEmblem/><span>AirTwin</span></div>
                    <h1>登录工作空间</h1>
                    <p>管理区域数据，计算无线覆盖与飞行航线。</p>
                </header>
                <div class="login-fields">
                    <label>账号<input autocomplete="username" required value={username.value} onInput={(event:Event)=>setUsername((event.target as HTMLInputElement).value)}/></label>
                    <label>密码<input type="password" autocomplete="current-password" required value={password.value} onInput={(event:Event)=>setPassword((event.target as HTMLInputElement).value)}/></label>
                    {captcha.data?.captchaEnabled&&<div class="login-captcha-row">
                        <label>验证码<input required autocomplete="off" value={code.value} onInput={(event:Event)=>setCode((event.target as HTMLInputElement).value)}/></label>
                        <button type="button" class="login-captcha-refresh" aria-label="刷新验证码" title="点击刷新验证码"
                            onClick={()=>void captcha.refetch()} disabled={captcha.isFetching}>
                            <img alt="登录验证码" src={`data:image/png;base64,${captcha.data.img}`}/>
                        </button>
                    </div>}
                </div>
                <Feedback error={captcha.error || submit.error}/>
                <button class="btn primary" disabled={!captcha.data || captcha.isFetching || submit.isPending}>{submit.isPending ? '正在登录…' : '登录'}</button>
                {captcha.isError&&<button type="button" class="btn secondary" onClick={()=>void captcha.refetch()}>重试连接</button>}
            </form>
        </div>
    </main>;
}, { name: "Login", props: ["onLogin", "dark", "onToggleTheme"], inheritAttrs: false });
const LiveWorkspace = defineComponent((props: {dark:boolean;onToggleTheme:()=>void}, { slots }) => {
    const cache = useQueryClient();
    const grants = reactive(useQuery({queryKey:['live-operation-permissions'],queryFn:({signal})=>spring<string[]>('/airtwin/permissions',{signal}),retry:false}));
    const project = shallowRef(''), setProject = (next: typeof project.value | ((previous: typeof project.value) => typeof project.value)) => { project.value = typeof next === "function" ? (next as (previous: typeof project.value) => typeof project.value)(project.value) : next; }, name = shallowRef(''), setName = (next: typeof name.value | ((previous: typeof name.value) => typeof name.value)) => { name.value = typeof next === "function" ? (next as (previous: typeof name.value) => typeof name.value)(name.value) : next; };
    const creating = shallowRef(false), setCreating = (next: typeof creating.value | ((previous: typeof creating.value) => typeof creating.value)) => { creating.value = typeof next === "function" ? (next as (previous: typeof creating.value) => typeof creating.value)(creating.value) : next; };
    const projects = reactive(useQuery(computed(() => ({ queryKey: ['live-projects'], queryFn: ({ signal }: {
            signal: AbortSignal;
        }) => spring<Page<Project>>('/airtwin/projects?size=100', { signal }), retry: false }))));
    watchLifecycle(() => {
        if (projects.data && !project.value && projects.data.rows.length)
            setProject(initialProject(projects.data.rows)!);
    }, () => [projects.data, project.value]);
    const create = reactive(useMutation({ mutationFn: () => {
            if (!name.value.trim())
                throw new Error('请输入项目名称');
            return spring<Project>('/airtwin/projects', { method: 'POST', body: JSON.stringify({ name: name.value.trim() }) });
        }, onSuccess: p => { setProject(p.id); setName(''); setCreating(false); void cache.invalidateQueries({ queryKey: ['live-projects'] }); } }));
    const removeProject = reactive(useMutation({
        mutationFn: async (p: Project) => {
            const summary = await spring<{jobs:number;records?:number;scenes:number;assets:number;activeJobs:number}>(`${pid(p.id)}/deletion-summary`);
            if (summary.activeJobs > 0) throw new Error('该项目还有活动任务，请先在计算记录中取消任务并等待停止。');
            const accepted = await confirmDialog(`永久删除项目“${p.name}”？将删除 ${summary.scenes} 个区域、${summary.records??summary.jobs} 条记录、${summary.assets} 个文件。此操作不可恢复。`);
            if (!accepted) return false;
            const confirmation = p.name;
            await spring(pid(p.id), {method:'DELETE',body:JSON.stringify({confirmation})});
            return true;
        },
        onSuccess: async (deleted, p) => {
            if (!deleted) return;
            await cache.cancelQueries({predicate:q=>q.queryKey.includes(p.id)});
            cache.removeQueries({predicate:q=>q.queryKey.includes(p.id)});
            cache.setQueryData<Page<Project>>(['live-projects'], old=>old ? {...old, total:Math.max(0,old.total-1),rows:old.rows.filter(row=>row.id!==p.id)} : old);
            if(project.value===p.id) setProject('');
            void projects.refetch();
        },
    }));
    const signout = reactive(useMutation({ mutationFn: logout }));
    const projectControls = computed(() => <section class="project-controls" aria-label="项目管理"><div class="side-head"><b>项目</b><button type="button" aria-label="刷新项目列表" onClick={() => {void projects.refetch();void grants.refetch();}} disabled={projects.isFetching}><RefreshCw size={14}/></button></div><label>当前项目<select aria-label="选择项目" value={project.value} disabled={projects.isPending} onChange={(e: any) => setProject(e.target.value)}><option value="" disabled>{projects.isPending ? '加载项目…' : '暂无项目'}</option>{projects.data?.rows.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><Feedback error={projects.error || removeProject.error}/>{grants.isError&&<p role="alert" class="live-error">操作权限加载失败。 <button type="button" onClick={()=>void grants.refetch()}>重试</button></p>}<div class="project-action-row"><button type="button" class="project-action" aria-expanded={creating.value} onClick={async () => { setCreating(!creating.value); create.reset(); }}><Plus size={14}/><span>新建项目</span></button>{!grants.isError&&canOperate(grants.data,operation.deleteProject)&&<button type="button" class="project-action project-delete" disabled={!project.value || removeProject.isPending} onClick={async () => { const p=projects.data?.rows.find(p=>p.id===project.value); if(p) removeProject.mutate(p); }}><Trash2 size={14}/><span>删除项目</span></button>}</div>{creating.value && <form onSubmit={(e: any) => {
                e.preventDefault();
                if (!create.isPending)
                    create.mutate();
            }}><label>项目名称<input autofocus required maxlength={100} value={name.value} onInput={(e: any) => setName(e.target.value)} placeholder="例如：五山校区研究"/></label><Feedback error={create.error}/><div class="live-actions"><button class="btn primary" disabled={create.isPending || !name.value.trim()}>{create.isPending ? '创建中…' : '创建并进入'}</button><button type="button" disabled={create.isPending} onClick={async () => setCreating(false)}>取消</button></div></form>}</section>);
    return () => {
        return <div class="app-shell live-shell">
    <header class="topbar flight-header">
      <div class="flight-identity"><div class="brand"><AirTwinEmblem/><b class="brand-name">AirTwin</b></div><div id="workbench-header" class="workbench-header"/></div>
      <div id="workbench-steps" class="flight-steps"/>
      <div class="flight-actions">
        {!project.value&&<span class="top-status">{projects.isPending?'正在加载项目…':'未选择项目'}</span>}
        <div id="workbench-actions" class="top-work-actions"/>
        <ThemeToggle dark={props.dark} onToggle={props.onToggleTheme}/>
        <button type="button" class="btn secondary signout-trigger" aria-label="退出登录" title="退出登录" disabled={signout.isPending} onClick={()=>signout.mutate()}><LogOut size={15} aria-hidden="true"/><span>退出</span></button>
      </div>
    </header>
    {project.value ? <ProjectWorkbench key={project.value} project={project.value} projectName={projects.data?.rows.find(p=>p.id===project.value)?.name ?? '项目'} onSelectProject={(id:string)=>setProject(id)} ownerId={projects.data?.rows.find(p=>p.id===project.value)?.owner_id} projectControls={projectControls.value} grants={grants.isError?undefined:grants.data}/> : <div class="workspace"><aside class="sidebar live-scroll">{projectControls.value}<div class="side-section">项目资源</div><p>项目创建后，可导入区域并查看计算记录。</p></aside><main class="center"><header class="canvas-toolbar"><Map size={16}/> 区域工作空间</header><section class="map-panel"><div class="map-placeholder"><FolderOpen size={28}/><h2>{projects.isPending ? '正在加载工作台' : projects.isError ? '项目列表暂时不可用' : '工作台已就绪'}</h2><p>{projects.isPending ? '正在读取已有项目。' : projects.isError ? '请在左侧重试加载项目。' : '从左侧新建项目，再导入建筑和基站。'}</p></div></section></main><aside class="inspector live-scroll"><h3>场景数据</h3><p>创建项目后，即可导入仿真区域、计算无线覆盖和规划航线。</p></aside></div>}
    <footer class="statusbar"><span>AirTwin 仿真平台</span><span>仿真结果仅供研究分析，不作为飞行放行依据。</span><Feedback error={signout.error}/></footer>
  </div>;
    };
}, { name: "LiveWorkspace", props: ["dark", "onToggleTheme"], inheritAttrs: false });
async function loadScenes(root:string,signal:AbortSignal):Promise<Page<Scene>> {
    const rows:Scene[]=[];
    for(let page=1;;page++){
        const batch=await spring<Page<Scene>>(`${root}/scenes?page=${page}&size=100`,{signal});
        rows.push(...batch.rows);
        if(!batch.rows.length || page*100>=batch.total)return {rows,total:batch.total};
    }
}
const ProjectWorkbench = defineComponent((props: {
    project: string;
    projectName: string;
    ownerId?: number;
    onSelectProject?:(id:string)=>void;
    projectControls: VNodeChild;
    grants?: readonly string[];
}, { slots }) => {
    const cache = useQueryClient(), root = computed(() => pid(props.project));
    const canSubmit=computed(()=>canOperate(props.grants,operation.submit));
    const canExport=computed(()=>canOperate(props.grants,operation.export));
    const canDeleteRecord=computed(()=>canOperate(props.grants,operation.deleteRecord));
    const contextSection=shallowRef<'scene'|'setup'|'summary'>('scene');
    const agentOpen=shallowRef(false);
    const agentMounted=shallowRef(false),agentTrigger=shallowRef<HTMLButtonElement|null>(null);
    function closeAgent(){agentOpen.value=false;void nextTick(()=>agentTrigger.value?.focus());}
    function toggleAgent(){if(agentOpen.value){closeAgent();return;}agentMounted.value=true;agentOpen.value=true;}
    const newCalculation=shallowRef<{scene:string;version:number;name:string;kind:CalculationKind|'';importing:boolean;origin?:Job}|null>(null);
    const missionPreview=shallowRef<InspectionMission|null>(null);
    const lastViewedJobId=shallowRef('');
    const drawer=shallowRef<'none'|'resources'|'context'>('none');
    const resourcesExpanded=shallowRef(true), contextExpanded=shallowRef(true);
    const recordsOpen=shallowRef(true);
    const recordKind=shallowRef(''),recordState=shallowRef(''),recordPage=shallowRef(1),recordPageSize=12;
    const regionSection=shallowRef<'overview'|'files'>('overview');
    const stationSaved=shallowRef<number>(), stationReloadError=shallowRef<unknown>();
    const pickingStation=shallowRef(false),stationMapAction=shallowRef<StationMapAction|null>(null);
    const selectedStationId=shallowRef('');
    const displayedRadioLayer=shallowRef<{jobId:string;layer:ActiveRadioLayer|undefined}>();
    const stationDraftMarkers=shallowRef<StationDraftMarker[]>([]);
    const view = shallowRef<'scene' | 'result'>('scene'), setView = (next: typeof view.value | ((previous: typeof view.value) => typeof view.value)) => { view.value = typeof next === "function" ? (next as (previous: typeof view.value) => typeof view.value)(view.value) : next; };
    const quickTarget = shallowRef<{
        id: string;
        height: number;
    } | null>(null), setQuickTarget = (next: typeof quickTarget.value | ((previous: typeof quickTarget.value) => typeof quickTarget.value)) => { quickTarget.value = typeof next === "function" ? (next as (previous: typeof quickTarget.value) => typeof quickTarget.value)(quickTarget.value) : next; };
    const scene = shallowRef(''), setScene = (next: typeof scene.value | ((previous: typeof scene.value) => typeof scene.value)) => { scene.value = typeof next === "function" ? (next as (previous: typeof scene.value) => typeof scene.value)(scene.value) : next; }, jobId = shallowRef(''), setJobId = (next: typeof jobId.value | ((previous: typeof jobId.value) => typeof jobId.value)) => { jobId.value = typeof next === "function" ? (next as (previous: typeof jobId.value) => typeof jobId.value)(jobId.value) : next; };
    const mode=computed(()=>jobId.value?'result':'browse');
    const sceneJson = shallowRef(''), setSceneJson = (next: typeof sceneJson.value | ((previous: typeof sceneJson.value) => typeof sceneJson.value)) => { sceneJson.value = typeof next === "function" ? (next as (previous: typeof sceneJson.value) => typeof sceneJson.value)(sceneJson.value) : next; };
    const importOpen = shallowRef(false), setImportOpen = (next: typeof importOpen.value | ((previous: typeof importOpen.value) => typeof importOpen.value)) => { importOpen.value = typeof next === "function" ? (next as (previous: typeof importOpen.value) => typeof importOpen.value)(importOpen.value) : next; };
    const cityImportAsset=shallowRef('');
    const cityDrawnRange=shallowRef<GeographicBounds|null>(null),cityPickingRange=shallowRef(false);
    const importStationMap=shallowRef<ImportStationMap|null>(null),importStationPoint=shallowRef<StationGroundPoint|null>(null);
    const importStationPicking=shallowRef(false);
    function setCityImportMap(id:string){
        cityImportAsset.value=id;cityDrawnRange.value=null;cityPickingRange.value=false;
        importStationMap.value=null;importStationPoint.value=null;importStationPicking.value=false;
    }
    watch(importOpen,open=>{if(!open)setCityImportMap('');},{flush:'sync'});
    const cityOverview=computed(()=>mode.value==='browse'&&importOpen.value&&contextSection.value==='scene'?cityImportAsset.value:'');
    watchLifecycle(() => {if(!newCalculation.value?.importing)setImportOpen(false);}, () => [scene.value]);
    const initialRegionSelected = shallowRef(false);
    const scenes = reactive(useQuery(computed(() => ({ queryKey: ['live-scenes', props.project], queryFn: ({ signal }: {
            signal: AbortSignal;
        }) => loadScenes(root.value,signal), retry: false }))));
    const pinnedVersion=shallowRef<number>();
    const selected = computed(() => scenes.data?.rows.find(s => s.id === scene.value));
    const version=computed(()=>pinnedVersion.value ?? selected.value?.current_version);
    function closeNewCalculation() {const importing=newCalculation.value?.importing;newCalculation.value=null;missionPreview.value=null;if(importing)setImportOpen(false);}
    function clearContext() {
        pinnedVersion.value=undefined;setJobId('');setQuickTarget(null);setView('scene');
        contextSection.value='scene';closeNewCalculation();setImportOpen(false);setSceneJson('');
        stationSaved.value=undefined;stationReloadError.value=undefined;
        selectedStationId.value='';
        resetStationMap();
    }
    function currentRegion(id:string) {
        initialRegionSelected.value=true;
        clearContext();setScene(id);drawer.value='none';
        regionSection.value='overview';
    }
    function openNewCalculation() {
        if(!canSubmit.value||newCalculation.value)return;
        const region=selected.value;
        newCalculation.value={scene:region?.id??'',version:region?.current_version??0,name:region?.name??'',kind:'',importing:false,origin:selectedJob.value};
    }
    function selectCalculationRegion(id:string) {
        const draft=newCalculation.value, region=scenes.data?.rows.find(row=>row.id===id);
        if(!draft||draft.importing)return;
        missionPreview.value=null;
        newCalculation.value={...draft,scene:region?.id??'',version:region?.current_version??0,name:region?.name??''};
    }
    function openImport() {
        const draft=newCalculation.value;
        if(!draft||draft.importing)return;
        newCalculation.value={...draft,importing:true};missionPreview.value=null;
        setJobId('');if(draft.scene)setScene(draft.scene);pinnedVersion.value=draft.scene?draft.version:undefined;setView('scene');resetStationMap();
        contextSection.value='scene';drawer.value='context';setImportOpen(true);
    }
    function resumeCalculationImport(saved?:SceneSnapshot) {
        const draft=newCalculation.value;
        if(!draft?.importing){setImportOpen(false);if(saved)currentRegion(saved.id);return;}
        setImportOpen(false);
        if(draft.origin)openJob(draft.origin);else currentRegion(draft.scene);
        if(saved){
            cache.setQueryData(['live-scene',props.project,saved.id,saved.version],saved);
            cache.setQueryData<Page<Scene>>(['live-scenes',props.project],list=>{
                if(!list)return {rows:[{id:saved.id,name:saved.document.name,current_version:saved.current_version}],total:1};
                const exists=list.rows.some(row=>row.id===saved.id);
                const row={id:saved.id,name:saved.document.name,current_version:saved.current_version};
                return {...list,rows:exists?list.rows.map(item=>item.id===saved.id?row:item):[...list.rows,row],total:list.total+(exists?0:1)};
            });
        }
        newCalculation.value={...draft,importing:false,...(saved?{scene:saved.id,version:saved.version,name:saved.document.name}:{})};
    }
    function toggleDrawer(target:'resources'|'context') {
        drawer.value=drawer.value===target?'none':target;
    }
    function openJob(j:Job) {
        if(!j.scene_id || !j.scene_version)return;
        clearContext();contextSection.value='summary';drawer.value='none';
        initialRegionSelected.value=true;
        lastViewedJobId.value=j.id;
        rememberCalculation(props.ownerId,props.project,j.id);
        pinnedVersion.value=j.scene_version;setScene(j.scene_id);setJobId(j.id);setQuickTarget(null);
        setView(j.kind==='FLEET_PLAN'?'scene':'result');
    }
    const eventsConnected = useJobEvents(() => props.project, () => jobId.value);
    const jobs = reactive(useQuery(computed(() => ({ queryKey: ['live-jobs', props.project], queryFn: async ({ signal }: {signal:AbortSignal}) => {
        const rows=new globalThis.Map<string, Job>();
        for(let page=1;;page++) {
            const batch=await spring<Page<Job>>(`${root.value}/jobs?page=${page}&size=100`,{signal});
            for(const job of batch.rows) rows.set(job.id,job);
            if(!batch.rows.length || page*100>=batch.total) return {rows:[...rows.values()],total:rows.size};
        }
    }, retry:false, refetchInterval:eventsConnected.value?false:15000,refetchIntervalInBackground:false }))));
    watchLifecycle(() => {
        // Wait for both refreshed lists. Polling must not override manual navigation.
        if(initialRegionSelected.value||!scenes.isSuccess||scenes.isFetching||jobs.isPending||jobs.isFetching)return;
        if(jobs.isSuccess){
            const saved=initialCalculation(props.ownerId,props.project,jobs.data.rows,scenes.data.rows);
            if(saved){openJob(saved);return;}
        }
        initialRegionSelected.value=true;
        if(!scene.value&&scenes.data.rows[0])currentRegion(scenes.data.rows[0].id);
    },()=>[scenes.isSuccess,scenes.isFetching,scenes.data,jobs.isSuccess,jobs.isPending,jobs.isFetching,jobs.data]);
    const recentRegionJob=computed(()=>{
        if(!scene.value)return undefined;
        const rows=jobs.data?.rows;
        return rows?.find(j=>j.id===lastViewedJobId.value&&j.scene_id===scene.value&&j.scene_version)
            ?? records.value.find(r=>r.latest.scene_id===scene.value&&r.latest.scene_version)?.latest;
    });
    const records=computed(()=>groupJobRecords((jobs.data?.rows??[]).map(j=>selectedDetail.value?.id===j.id?selectedDetail.value:j)));
    const filteredRecords=computed(()=>records.value.filter(({latest:j})=>(!recordKind.value||j.kind===recordKind.value)&&(!recordState.value||j.state===recordState.value)));
    const recordPages=computed(()=>Math.max(1,Math.ceil(filteredRecords.value.length/recordPageSize)));
    const shownPage=computed(()=>Math.min(recordPage.value,recordPages.value));
    const visibleRecords=computed(()=>filteredRecords.value.slice((shownPage.value-1)*recordPageSize,shownPage.value*recordPageSize));
    function showSceneSection() {
        contextSection.value='scene';drawer.value='context';
    }
    function showSummarySection() {
        if(!jobId.value&&recentRegionJob.value)openJob(recentRegionJob.value);
        if(jobId.value)contextSection.value='summary';
        drawer.value='context';
    }
    const snapshot = reactive(useQuery(computed(() => ({ queryKey: ['live-scene', props.project, scene.value, version.value], enabled: !!version.value,
        queryFn: ({ signal }: {
            signal: AbortSignal;
        }) => spring<SceneSnapshot>(`${root.value}/scenes/${encodeURIComponent(scene.value)}?version=${version.value}`, { signal }), retry: false }))));
    const latestSceneVersion=computed(()=>Math.max(selected.value?.current_version??0,snapshot.data?.current_version??0));
    const stationMapEditable=computed(()=>mode.value==='browse'&&!importOpen.value&&contextSection.value==='scene'
        &&!newCalculation.value&&!!scene.value&&snapshot.data?.id===scene.value&&snapshot.data?.version===latestSceneVersion.value);
    function resetStationMap(){
        pickingStation.value=false;stationMapAction.value=null;stationDraftMarkers.value=[];
    }
    watch(stationMapEditable,editable=>{if(!editable)resetStationMap();});
    watch(regionSection,section=>{if(section!=='overview')resetStationMap();});
    function openStationOnMap(action:StationMapAction) {
        if(!stationMapEditable.value)return;
        if(action.kind==='select')pickingStation.value=false;
        regionSection.value='overview';
        showSceneSection();
        stationMapAction.value=action;
    }
    function trackStation(id:string,selected=true){
        if(selected)selectedStationId.value=id;
        else if(selectedStationId.value===id)selectedStationId.value='';
    }
    function updateSceneCache(project:string, saved:SceneSnapshot) {
        cache.setQueryData(['live-scene',project,saved.id,saved.version],saved);
        cache.setQueryData<Page<Scene>>(['live-scenes',project],list=>list&&({
            ...list, rows:list.rows.map(row=>row.id===saved.id&&row.current_version<saved.current_version
                ? {...row,current_version:saved.current_version} : row),
        }));
    }
    function openCurrentScene(id:string) {
        const panel=drawer.value;
        currentRegion(id);
        drawer.value=panel;
    }
    function onStationSaved(project:string,saved:SceneSnapshot,keepOpen:boolean) {
        updateSceneCache(project,saved);
        void cache.invalidateQueries({queryKey:['live-scenes',project]});
        if(!keepOpen||project!==props.project||scene.value!==saved.id||contextSection.value!=='scene')return;
        openCurrentScene(saved.id);
        stationSaved.value=saved.version;
    }
    async function reloadCurrentScene() {
        const id=scene.value, project=props.project;
        stationReloadError.value=undefined;
        try {
            const latest=await spring<SceneSnapshot>(`${pid(project)}/scenes/${encodeURIComponent(id)}`);
            updateSceneCache(project,latest);
            if(project===props.project&&scene.value===id&&contextSection.value==='scene')openCurrentScene(id);
        } catch(err) {
            if(project===props.project&&scene.value===id)stationReloadError.value=err;
        }
    }
    const detail = reactive(useQuery(computed(() => ({ queryKey: ['live-job', props.project, jobId.value], enabled: !!jobId.value, queryFn: ({ signal }: {
            signal: AbortSignal;
        }) => spring<Job>(`${root.value}/jobs/${encodeURIComponent(jobId.value)}/result`, { signal }), retry: false, refetchInterval: (q: {state:{error:unknown;data?:Job}}) => q.state.error || (!eventsConnected.value && q.state.data && active(q.state.data.state)) ? 15000 : false, refetchIntervalInBackground: false }))));
    const selectedDetail=computed(()=>jobId.value&&detail.data?.id===jobId.value?detail.data:undefined);
    const selectedJob=computed(()=>selectedDetail.value??jobs.data?.rows.find(j=>j.id===jobId.value));
    const successfulSceneRuns=computed(()=>records.value.flatMap(record=>record.runs).filter(run=>
        run.scene_id===scene.value&&run.scene_version===version.value&&run.state==='SUCCEEDED'));
    function jumpToScene(target: 'region'|'stations') {
        regionSection.value='overview';
        contextExpanded.value=true;
        showSceneSection();
        void nextTick(()=>{
            if(target==='stations')document.getElementById('region-stations')?.scrollIntoView({block:'nearest'});
            else document.getElementById('workbench-context')?.scrollTo({top:0});
        });
    }
    function jumpToResult(run?:Job) {
        if(!run)return;
        if(run.id!==jobId.value)openJob(run);
        contextExpanded.value=true;
        showSummarySection();
    }
    const selectedRecord=computed(()=>selectedJob.value?records.value.find(r=>r.id===recordIdOf(selectedJob.value!)):undefined);
    function selectRun(id:string) {
        const run=selectedRecord.value?.runs.find(j=>j.id===id);
        if(!run||id===jobId.value)return;
        openRun(run);
    }
    function openRun(run:Job) {
        const section=contextSection.value, previousView=view.value, previousDrawer=drawer.value;
        openJob(run);contextSection.value=section;setView(previousView);drawer.value=previousDrawer;
    }
    function openTaskSetup() {
        if(!canSubmit.value||!jobId.value)return;
        contextSection.value='setup';drawer.value='context';
    }
    const result = computed(() => detail.data?.result as {
        layers?: {
            heightM: number;
        }[];
    } | undefined);
    const footprints=useSceneBuildings(()=>mode.value==='result'&&(detail.data?.kind==='RADIO_MAP'||detail.data?.kind==='FLEET_PLAN'&&view.value==='result')&&snapshot.data
        ?{project:props.project,version:snapshot.data.version,document:snapshot.data.document}:undefined);
    const jobInput=reactive(useQuery(computed(()=>({queryKey:['job-input',props.project,jobId.value],enabled:!!jobId.value&&(contextSection.value==='setup'||selectedJob.value?.kind==='FLEET_PLAN'),
        queryFn:({signal}:{signal:AbortSignal})=>spring<{options:Record<string,unknown>;radio_job_id?:string}>(`${root.value}/jobs/${encodeURIComponent(jobId.value)}/input`,{signal}),staleTime:Infinity,retry:false}))));
    const fleetInput=computed(()=>selectedJob.value?.kind==='FLEET_PLAN'?jobInput.data as {options:FleetInput;radio_job_id?:string}|undefined:undefined);
    const replayTime=shallowRef(0),focusedAircraft=shallowRef(''),replanAt=shallowRef<number|null>(null);
    const fleetJob=computed(()=>detail.data?.kind==='FLEET_PLAN'&&detail.data.state==='SUCCEEDED'&&detail.data.id===jobId.value?detail.data:undefined);
    const fleetScene=computed(()=>Boolean(mode.value==='result'&&fleetJob.value&&view.value==='scene'));
    const radioSourceId=computed(()=> (fleetJob.value?.result as {radioJobId?:string}|undefined)?.radioJobId??fleetInput.value?.radio_job_id);
    const fleetRadio=useFleetRadioSource(()=>props.project,()=>fleetJob.value,()=>radioSourceId.value);
    const tracks=computed(()=>tracksFrom(fleetJob.value?.result));
    const flightEnd=computed(()=>Math.max(0,...tracks.value.map(t=>t.timesSeconds.at(-1)!)));
    const showFleetHeatmap=shallowRef(false), fleetHeight=shallowRef<number>(), fleetMetric=shallowRef<RadioMetric>('sinrDb');
    const fleetShape=shallowRef<RadioOverlayShape>('surface');
    const heatmapOpen=computed(()=>fleetScene.value&&showFleetHeatmap.value);
    const fleetLayers=computed(()=>{
        const grid=fleetRadio.grid.value, area=snapshot.data;
        if(!grid||!area||area.version!==fleetJob.value?.scene_version)return [];
        const {widthM,lengthM}=area.document.bounds;
        return grid.layers.filter(layer=>overlayFits({...grid,layers:[layer]},widthM,lengthM)).sort((a,b)=>a.heightM-b.heightM);
    });
    const fleetRadioLayer=computed(()=>{
        const layers=fleetLayers.value, startHeight=tracks.value[0]?.points[0]?.[2];
        return layers.find(layer=>layer.heightM===fleetHeight.value)??(startHeight===undefined?layers[0]:
            layers.reduce<(typeof layers)[number]|undefined>((best,layer)=>!best||Math.abs(layer.heightM-startHeight)<Math.abs(best.heightM-startHeight)?layer:best,undefined));
    });
    const availableFleetMetrics=computed(()=> (['sinrDb','rssDbm','interferencePowerW','communicationRisk'] as const)
        .filter(metric=>fleetRadioLayer.value?.[metric]?.some(value=>value!==null)));
    const activeFleetMetric=computed(()=>availableFleetMetrics.value.includes(fleetMetric.value)?fleetMetric.value:availableFleetMetrics.value[0]);
    const fleetOverlay=computed(()=>{
        const layer=fleetRadioLayer.value, grid=fleetRadio.grid.value, metric=activeFleetMetric.value;
        if(!heatmapOpen.value||!layer||!grid||!metric)return;
        return {value:{...grid,layers:[layer]},metric,shape:fleetShape.value,opacity:.45,planningBackdrop:true};
    });
    const step=computed(()=>Number(fleetInput.value?.options.timeStepSeconds??1));
    const lastReplanSecond=computed(()=>replanSecond(flightEnd.value,step.value,flightEnd.value));
    const canReplan=computed(()=>Boolean(canOperate(props.grants,operation.replan)&&fleetScene.value&&snapshot.data&&fleetInput.value?.radio_job_id&&
      fleetInput.value.options.presenceMode==='mission-active'&&!fleetInput.value.options.sectorActivitySchedule&&lastReplanSecond.value!==null));
    watch(canReplan,allowed=>{if(!allowed)replanAt.value=null;});
    watch(jobId,()=>{
        focusedAircraft.value='';replanAt.value=null;replayTime.value=0;
        showFleetHeatmap.value=false;fleetHeight.value=undefined;fleetMetric.value='sinrDb';fleetShape.value='surface';
    });
    watch(view,()=>{replayTime.value=0;replanAt.value=null;});
    const updateReplayTime=(time:number)=>{replayTime.value=time;};
    const focusAircraft=(id:string)=>{focusedAircraft.value=id;};
    const openReplan=(time:number)=>{replanAt.value=replanSecond(time,step.value,flightEnd.value);};
    const savedMission=computed<InspectionMission|null>(()=>{
        if(!fleetInput.value)return null;
        const options=fleetInput.value.options;
        const result=selectedDetail.value?.result as {assignment?:{routes:Pick<InspectionMission['tasks'][number],'uavId'|'waypoints'>[]};taskAssignments?:Omit<InspectionMission['tasks'][number],'earliestDepartureSeconds'>[]}|undefined;
        const resolved=result?.taskAssignments??result?.assignment?.routes;
        const tasks=options.tasks.flatMap(t=>{
            const assignment=result?.taskAssignments?.find(r=>r.uavId===t.uavId);
            const start=assignment?.start??t.start,goal=assignment?.goal??t.goal;
            return start&&goal?[{...t,start,goal,waypoints:resolved?.find(r=>r.uavId===t.uavId)?.waypoints??t.waypoints??[]}]:[];
        });
        return {name:'巡检任务',tasks,
            unassignedWaypoints:resolved?undefined:options.unassignedWaypoints,layers:options.altitudeLayersM,boundary:options.operationalBoundary??[],
            noFlyZones:options.noFlyZones??[],riskZones:options.riskZones??[],options:{},warnings:[]};
    });
    const flightExtent=computed(()=>{
        if(!tracks.value.length)return;
        let min=Infinity,max=-Infinity;
        const include=(z:number)=>{min=Math.min(min,z);max=Math.max(max,z);};
        for(const track of tracks.value)for(const point of track.points)include(point[2]);
        for(const task of savedMission.value?.tasks??[]){
            include(task.start[2]);
            for(const point of task.waypoints)include(point.position[2]);
        }
        for(const point of savedMission.value?.unassignedWaypoints??[])include(point.position[2]);
        return {min,max};
    });
    const fleetFraming=computed(()=>{
        const overlay=fleetOverlay.value,extent=flightExtent.value,bounds=snapshot.data?.document.bounds;
        if(!overlay||!extent||!bounds)return;
        return fleetRadioPresentation(overlay.value.layers[0],overlay.metric,overlay.shape,bounds.widthM,bounds.lengthM,
            overlay.value.gridResolutionM,extent);
    });
    const renderFleetTools=()=> <section class="fleet-radio-layer" id="fleet-radio-layer" aria-label="航迹热力图设置">
        <strong title="规划任务使用的无线图，不随回放时间变化。">规划热力图</strong>
        {fleetRadio.status.value==='loading'||snapshot.isPending?<span role="status">正在读取规划无线图…</span>
          :fleetRadio.status.value==='error'?<span role="status">无线图读取失败 <button type="button" class="btn secondary" onClick={fleetRadio.retry}>重试</button></span>
          :!fleetRadioLayer.value?<span role="status">此任务没有与区域版本匹配的无线图。</span>
          :<>
          <label>图层高度<select value={fleetRadioLayer.value.heightM} onChange={(e:Event)=>{fleetHeight.value=Number((e.target as HTMLSelectElement).value);}}>
            {fleetLayers.value.map(layer=><option key={layer.heightM} value={layer.heightM}>{layer.heightM} m</option>)}
          </select></label>
          {activeFleetMetric.value
            ?<><RadioMetricSelect metric={activeFleetMetric.value} available={availableFleetMetrics.value} onChange={metric=>{fleetMetric.value=metric;}}/>
              <label title="曲面起伏反映当前指标，不是飞行高度。">形态<select value={fleetShape.value}
                onChange={(e:Event)=>{fleetShape.value=(e.target as HTMLSelectElement).value as RadioOverlayShape;}}>
                <option value="surface">三维曲面</option><option value="slice">水平切片</option>
              </select></label>
              <RadioMetricLegend metric={activeFleetMetric.value}/>
              {!!fleetFraming.value?.liftM&&<small class="fleet-radio-offset" title="仅为避免画面遮挡；实际飞行高度见机队监控。">航迹 ↑ {fleetFraming.value.liftM} m</small>}</>
            :<span role="status">此高度没有有效无线样本。</span>}
          </>}
      </section>;
    const renderFleetViewSwitch=()=> <div class="view-switch" role="group" aria-label="结果视图切换">
        <button type="button" aria-pressed={view.value==='scene'} onClick={()=>setView('scene')}>三维回放</button>
        <button type="button" aria-pressed={view.value==='result'} onClick={()=>setView('result')}>二维轨迹</button>
        {fleetScene.value&&<button type="button" aria-pressed={heatmapOpen.value} aria-controls={heatmapOpen.value?'fleet-radio-layer':undefined}
          onClick={()=>{showFleetHeatmap.value=!showFleetHeatmap.value;}}><Layers size={14} aria-hidden="true"/>热力图</button>}
      </div>;
    const refresh = () => { void cache.invalidateQueries({ queryKey: ['live-jobs', props.project] }); void cache.invalidateQueries({ queryKey: ['live-job', props.project, jobId.value] }); };
    function showCalculation(job:Job,height?:number) {
        cache.setQueryData<Page<Job>>(['live-jobs',props.project],previous=>{
            if(!previous||previous.rows.some(j=>j.id===job.id))return previous;
            return {rows:[job,...previous.rows],total:previous.total+1};
        });
        openJob(job);
        setQuickTarget(height===undefined?null:{id:job.id,height});
        refresh();
    }
    async function forgetDeletedJobs(ids:Set<string>) {
        const key=['live-jobs',props.project];
        const matches=(q:{queryKey:readonly unknown[]})=>q.queryKey[1]===props.project&&
            ['live-job','job-input'].includes(String(q.queryKey[0]))&&ids.has(String(q.queryKey[2]));
        await Promise.all([cache.cancelQueries({queryKey:key,exact:true}),cache.cancelQueries({predicate:matches})]);
        cache.setQueryData<Page<Job>>(key,previous=>{
            if(!previous)return previous;
            const rows=previous.rows.filter(j=>!ids.has(j.id));
            return {rows,total:rows.length};
        });
        cache.removeQueries({predicate:matches});
        void cache.invalidateQueries({queryKey:key,exact:true});
    }
    const deleteJob = reactive(useMutation({
        mutationFn: ({id,runs}:{id:string;runs:Job[]}) => spring(`${root.value}/jobs/${encodeURIComponent(id)}/record`, {method:'DELETE'}),
        onSuccess: async (_data,{runs}) => {
            const ids=new Set(runs.map(j=>j.id));
            if(ids.has(jobId.value)) currentRegion(scene.value);
            await forgetDeletedJobs(ids);
        },
    }));
    const deleteVersion=reactive(useMutation({
        mutationFn: (run:Job)=>spring(`${root.value}/jobs/${encodeURIComponent(run.id)}/version`,{method:'DELETE'}),
        onSuccess: async (_data,run)=>{
            if(jobId.value===run.id) {
                const remaining=records.value.find(record=>record.id===recordIdOf(run))?.runs.find(other=>other.id!==run.id);
                if(remaining)openRun(remaining);
                else currentRegion(scene.value);
            }
            await forgetDeletedJobs(new Set([run.id]));
        },
    }));
    async function requestVersionDeletion(run:Job) {
        deleteVersion.reset();
        if(await confirmDialog(`永久删除计算版本「${jobVersionLabel(run)}」？同一记录中的其他版本会保留。`))
            deleteVersion.mutate(run);
    }
    const cancelRecord = reactive(useMutation({mutationFn:(id:string)=>spring(`${root.value}/jobs/${encodeURIComponent(id)}/cancel`,{method:'POST'}),onSuccess:refresh}));
    async function requestCancel(id:string) {if(await confirmDialog('取消该计算任务？'))cancelRecord.mutate(id);}
    const saveScene = reactive(useMutation({ mutationFn: () => spring<Scene>(`${root.value}/scenes`, { method: 'POST', body: JSON.stringify(JSON.parse(sceneJson.value) as unknown) }), onSuccess: s => { if(mode.value==='browse')currentRegion(s.id); void cache.invalidateQueries({ queryKey: ['live-scenes', props.project] }); } }));
    return () => {
        const job=selectedJob.value;
        // Keep the same scene mounted while the task is active or its detail is loading.
        const outcome=mode.value==='result'&&!fleetScene.value&&selectedDetail.value&&!active(selectedDetail.value.state)?selectedDetail.value:undefined;
        const fleetSceneHud=fleetScene.value&&!!snapshot.data;
        const stationId=snapshot.data?.document.baseStations.some(station=>station.id===selectedStationId.value)?selectedStationId.value:undefined;
        const fleetLayer=fleetOverlay.value;
        const activeRadioLayer=outcome?.kind==='RADIO_MAP'&&outcome.state==='SUCCEEDED'&&outcome.id===displayedRadioLayer.value?.jobId?displayedRadioLayer.value.layer
            :fleetLayer?{activeHeightM:fleetLayer.value.layers[0].heightM,activeMetric:fleetLayer.metric}:undefined;
        const uiContext={...activeRadioLayer,...(stationId?{selectedStationId:stationId}:{}),
            ...(focusedAircraft.value?{focusedUavId:focusedAircraft.value}:{})};
        const draft=newCalculation.value;
        const sceneMission=mode.value==='result'?savedMission.value:draft&&draft.scene===scene.value&&draft.version===version.value?missionPreview.value:null;
        const status=job ? job.stage==='PREPARING_RADIO'&&active(job.state)
            ? `准备无线覆盖 · ${job.stageProgress ?? 0}%`
            : `${states[job.state] ?? job.state}${active(job.state)?` · ${job.progress}%`:''}`
            : jobId.value ? detail.isError?'任务加载失败':'读取任务…' : scene.value ? '区域已选' : '未选择区域';
        const provenance=detail.data?.result as {engine?:string;settings?:Record<string,unknown>;gridResolutionM?:number;bandwidthHz?:number;radioLayerSchemaVersion?:number}|undefined;
        const conditions:[string,string][]=[];
        const settings=provenance?.settings;
        for(const [label,value,unit] of [
            ['结果图层版本',provenance?.radioLayerSchemaVersion,''],
            ['网格间距',provenance?.gridResolutionM??settings?.gridResolutionM,' m'],
            ['带宽',provenance?.bandwidthHz,' Hz'],['每发射源样本',settings?.samplesPerTx,''],
            ['最大反射深度',settings?.maxDepth,''],['随机种子',settings?.seed,''],
            ['SINR 门限',settings?.minSinrDb,' dB'],['速度上限',settings?.speedMps,' m/s'],
        ] as const)if(typeof value==='number'&&Number.isFinite(value))conditions.push([label,`${value}${unit}`]);
        const buildingStatus=snapshot.isError?'建筑底图所在场景读取失败，仍可查看热力图。'
          :!snapshot.data?'正在读取场景与建筑底图…':!snapshot.data.document.buildingAssetId?'此区域未关联建筑文件，仅显示热力图。'
          :footprints.isError?`建筑底图未加载：${message(footprints.error)}`:footprints.isPending?'正在加载建筑底图…':undefined;
        const resultDocument=snapshot.data?.version===version.value?snapshot.data?.document:undefined;
        const radioRun=successfulSceneRuns.value.find(run=>run.kind==='RADIO_MAP');
        const fleetRun=successfulSceneRuns.value.find(run=>run.kind==='FLEET_PLAN');
        const steps=[
            {label:'区域建模',done:!!resultDocument?.buildingAssetId,disabled:false,jump:()=>jumpToScene('region')},
            {label:'基站配置',done:!!resultDocument?.baseStations.length,disabled:!scene.value,jump:()=>jumpToScene('stations')},
            {label:'无线覆盖',done:!!radioRun,disabled:!radioRun,jump:()=>jumpToResult(radioRun)},
            {label:'航迹规划',done:!!fleetRun,disabled:!fleetRun,jump:()=>jumpToResult(fleetRun)},
        ];
        return <div class="workspace" data-mode={mode.value} data-drawer={drawer.value}
            data-resources-expanded={resourcesExpanded.value} data-context-expanded={contextExpanded.value}>
    <Teleport to="#workbench-header">
      <nav class="top-context" aria-label="项目、区域与任务">
        <span title={props.projectName}>{props.projectName}</span><span aria-hidden="true">›</span>
        <span title={selected.value?.name}>{selected.value?.name ?? '区域'}{version.value ? ' · v'+version.value : ''}</span><span aria-hidden="true">›</span>
        <span>{job ? taskNames[job.kind] ?? job.kind : '浏览'}</span>
      </nav>
    </Teleport>
    <Teleport to="#workbench-steps">
      <nav class="topbar-steps" aria-label="区域计算流程">
        {steps.map(step=><button type="button" key={step.label} data-complete={step.done} disabled={step.disabled}
            aria-label={`${step.label} · ${step.done?'已完成':'未完成'}`} onClick={step.jump}>
            <span class="topbar-step-mark" aria-hidden="true">{step.done&&<Check size={10}/>}</span>{step.label}
        </button>)}
      </nav>
    </Teleport>
    <Teleport to="#workbench-actions">
      <span class="top-status" data-state={job?.state} role="status" title={status}>{status}</span>
        <button type="button" class="btn secondary panel-toggle" aria-controls="workbench-resources" aria-expanded={resourcesExpanded.value}
            aria-label={resourcesExpanded.value?'收起左栏':'展开左栏'} title={resourcesExpanded.value?'收起左栏':'展开左栏'} onClick={()=>{resourcesExpanded.value=!resourcesExpanded.value;}}><PanelLeft size={15} aria-hidden="true"/></button>
        <button type="button" class="btn secondary panel-toggle" aria-controls="workbench-context" aria-expanded={contextExpanded.value}
            aria-label={contextExpanded.value?'收起右栏':'展开右栏'} title={contextExpanded.value?'收起右栏':'展开右栏'} onClick={()=>{contextExpanded.value=!contextExpanded.value;}}><PanelRight size={15} aria-hidden="true"/></button>
        <button type="button" class="btn secondary resource-trigger" aria-controls="workbench-resources" aria-expanded={drawer.value==='resources'} onClick={()=>toggleDrawer('resources')}>资源</button>
        <button type="button" class="btn secondary context-trigger" aria-controls="workbench-context" aria-expanded={drawer.value==='context'} onClick={()=>toggleDrawer('context')}>{contextSection.value==='summary'?'摘要':contextSection.value==='setup'?'配置':'场景'}</button>
        <button ref={agentTrigger} type="button" class="btn secondary ai-trigger" aria-expanded={agentOpen.value} aria-controls={agentMounted.value?'workbench-copilot':undefined} onClick={toggleAgent}><Sparkles size={15} aria-hidden="true"/>AI 副驾驶</button>
        {canSubmit.value&&<button type="button" class="btn primary" aria-haspopup="dialog" onClick={openNewCalculation}><Navigation2 size={16} aria-hidden="true"/>新建计算</button>}
        {canExport.value&&<JobExport job={mode.value==='result'?detail.data:undefined} project={props.project}/>}
    </Teleport>
    {agentMounted.value&&<AgentPanel open={agentOpen.value} project={props.project} scene={scene.value} version={version.value} sourceJob={selectedJob.value}
      sceneName={selected.value?`${selected.value.name}${version.value!==undefined?` v${version.value}`:''}`:undefined}
      focusedAircraft={focusedAircraft.value} selectedStationId={stationId} uiContext={uiContext}
      canSubmit={canSubmit.value} onOpenProject={props.onSelectProject} onOpenScene={currentRegion} onClose={closeAgent} onOpenJob={j=>{refresh();openJob(j);}}/>}
    <aside id="workbench-resources" class="sidebar live-scroll">{props.projectControls}<div class="side-head"><b>项目资源</b><button aria-label="刷新区域与任务" onClick={async () => { void scenes.refetch(); refresh(); }}><RefreshCw size={14}/></button></div>
      {mode.value==='result'?<div class="record-region" aria-label="本条计算的仿真区域"><strong>{selected.value?.name??'读取区域…'}</strong><small>场景版本 v{version.value??'—'}</small></div>
        :<label>浏览区域<select aria-label="仿真区域" value={scene.value} onChange={(e:Event)=>currentRegion((e.target as HTMLSelectElement).value)}><option value="">选择浏览区域</option>{scenes.data?.rows.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
      <Feedback error={scenes.error}/>{canSubmit.value&&<button type="button" class="import-trigger" onClick={openNewCalculation}><Plus size={15}/> 选择区域 / 新建计算</button>}
      <button type="button" class="side-section records-toggle" aria-expanded={recordsOpen.value} aria-controls="calculation-records" onClick={()=>{recordsOpen.value=!recordsOpen.value;}}>计算记录 · {jobs.data?records.value.length:'—'}</button>
      <Feedback error={jobs.error || deleteJob.error || cancelRecord.error}/>
      <div id="calculation-records" class="queue" hidden={!recordsOpen.value}>
        <div class="record-filters">
          <select aria-label="按任务类型筛选" value={recordKind.value} onChange={(e:Event)=>{recordKind.value=(e.target as HTMLSelectElement).value;recordPage.value=1;}}>
            <option value="">全部类型</option>{Object.entries(taskNames).map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </select>
          <select aria-label="按任务状态筛选" value={recordState.value} onChange={(e:Event)=>{recordState.value=(e.target as HTMLSelectElement).value;recordPage.value=1;}}>
            <option value="">全部状态</option>{Object.entries(states).map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        {visibleRecords.value.map(record=>{
          const j=record.latest;
          return <JobRecord key={record.id} project={props.project} job={j} selected={selectedRecord.value?.id===record.id}
          sceneName={scenes.data?.rows.find(s=>s.id===j.scene_id)?.name??'未知区域'} onOpen={()=>openJob(j)}>
          {active(j.state)?<button type="button" class="record-icon-action" title="取消任务" aria-label="取消任务" disabled={cancelRecord.isPending||j.state==='CANCEL_REQUESTED'} onClick={()=>void requestCancel(j.id)}><Square size={14}/></button>
          :canDeleteRecord.value&&<button type="button" class="record-icon-action record-delete" title="删除记录" aria-label="删除记录" disabled={deleteJob.isPending||deleteVersion.isPending} onClick={async()=>{
              const warning=record.runs.length>1?'永久删除该计算记录及其所有计算版本？':'永久删除该计算记录及结果？';
              if(await confirmDialog(warning+' 被航线规划引用的结果不能删除。'))deleteJob.mutate(record);
          }}><Trash2 size={14}/></button>}
        </JobRecord>;})}
        {!jobs.isPending&&!jobs.isError&&!visibleRecords.value.length&&<p>没有符合条件的记录。</p>}
        {recordPages.value>1&&<div class="record-pagination">
          <button type="button" class="btn secondary" disabled={shownPage.value===1} onClick={()=>{recordPage.value=shownPage.value-1;}}>上一页</button>
          <span>{shownPage.value} / {recordPages.value}</span>
          <button type="button" class="btn secondary" disabled={shownPage.value===recordPages.value} onClick={()=>{recordPage.value=shownPage.value+1;}}>下一页</button>
        </div>}
      </div>
    </aside>
    <main class={['center','drone-stage',fleetScene.value&&'center--fleet']}>
      {mode.value==='result'&&<div class="canvas-actions">
        <button type="button" class="btn secondary canvas-scene-fallback" onClick={()=>currentRegion(scene.value)}>场景</button>
        {fleetJob.value&&!fleetSceneHud&&renderFleetViewSwitch()}
      </div>}
      <section class={['map-panel',outcome&&'map-panel--results']}>
        {cityOverview.value
          ? <Suspense><CityMapPreview key={cityOverview.value} project={props.project} assetId={cityOverview.value}
              picking={cityPickingRange.value} onDraw={range=>{cityDrawnRange.value=range;cityPickingRange.value=false;}}
              regionFrame={importStationMap.value?.frame} referenceFrame={snapshot.data?.document.bounds} stationDrafts={importStationMap.value?.markers} pickingStation={importStationPicking.value}
              onStationPlace={point=>{importStationPoint.value=point;}} onStationCancel={()=>{importStationPicking.value=false;}}
              onCancelDraw={()=>{cityPickingRange.value=false;}}/></Suspense>
          : outcome
          ? outcome.state==='SUCCEEDED'&&outcome.kind==='RADIO_MAP'
              ? <RadioResult key={jobId.value} project={props.project} value={result.value} version={version.value} document={resultDocument}
                  onBrowseScene={()=>currentRegion(scene.value)} onStationFocus={trackStation} onLayerSelection={layer=>{displayedRadioLayer.value={jobId:outcome.id,layer};}}
                  initialHeight={quickTarget.value?.id===jobId.value?quickTarget.value?.height:undefined}
                  buildings={resultDocument?footprints.data?.buildings:undefined} buildingStatus={buildingStatus} controlsTarget="#result-layer-controls"/>
              : <JobOutcome key={jobId.value} job={outcome} value={result.value} focusedId={focusedAircraft.value} onFocus={focusAircraft} onReplayTime={updateReplayTime}
                  bounds={resultDocument?.bounds} buildings={resultDocument?footprints.data?.buildings:undefined}/>
          : scene.value&&snapshot.isPending ? <div class="scene-message" role="status">正在加载区域…</div>
          : scene.value&&snapshot.isError ? <div class="scene-message" role="alert">{message(snapshot.error)} <button class="btn secondary" onClick={()=>void snapshot.refetch()}>重试</button></div>
          : scene.value&&snapshot.data ? <Suspense><BuildingScene key={`${props.project}/${scene.value}/${snapshot.data.version}`}
              onBrowseScene={mode.value==='result'?()=>currentRegion(scene.value):undefined}
              project={props.project} document={snapshot.data.document} version={snapshot.data.version}
              regionBoundary={mode.value==='browse'&&!importOpen.value&&!newCalculation.value?true:undefined}
              pickingStation={stationMapEditable.value&&pickingStation.value}
              onStationPlace={point=>openStationOnMap({kind:'add',point})}
              onStationCancel={()=>{pickingStation.value=false;}}
              onStationSelect={stationMapEditable.value?id=>openStationOnMap({kind:'select',id}):undefined}
              onStationFocus={trackStation}
              stationDrafts={stationMapEditable.value?stationDraftMarkers.value:undefined}
              mission={sceneMission} radioOverlay={fleetOverlay.value} flightFraming={fleetFraming.value}
              v-slots={fleetSceneHud?{tools:()=>[renderFleetViewSwitch(),heatmapOpen.value&&renderFleetTools()]}:undefined}
              fleetResult={fleetScene.value?fleetJob.value?.result:undefined} focusedAircraft={fleetScene.value?focusedAircraft.value:undefined}
              onReplayTime={fleetScene.value?updateReplayTime:undefined} onReplan={canReplan.value?openReplan:undefined}/></Suspense>
          : <div class="map-placeholder"><Map size={24} strokeWidth={1.5} class="empty-map-icon"/><h2>{scene.value?'区域地图尚不可用':'尚未选择仿真区域'}</h2>
              {(!scene.value||canSubmit.value)&&<button class="btn secondary" onClick={openNewCalculation}>{scene.value?'新建计算':'选择区域 / 新建计算'}</button>}</div>}
      </section>
    </main>
    <aside id="workbench-context" class="inspector live-scroll" key={mode.value}>
      <header class="context-heading context-navigation">
        <nav class="workbench-tabs" aria-label="右栏面板">
          <button type="button" aria-pressed={contextSection.value==='scene'} onClick={showSceneSection}><Layers size={15} aria-hidden="true"/><span>场景数据</span></button>
          {canSubmit.value&&<button type="button" aria-pressed={contextSection.value==='setup'} disabled={!jobId.value} title={!jobId.value?'请先选择一条计算记录':undefined} onClick={openTaskSetup}><SlidersHorizontal size={15} aria-hidden="true"/><span>任务配置</span></button>}
          <button type="button" aria-pressed={contextSection.value==='summary'} disabled={mode.value!=='result'&&!recentRegionJob.value} onClick={showSummarySection}><ChartNoAxesColumnIncreasing size={15} aria-hidden="true"/><span>结果摘要</span></button>
        </nav>
        <button type="button" class="drawer-close" aria-label="收起右栏" title="收起右栏" onClick={()=>{drawer.value='none';}}><X size={16} aria-hidden="true"/></button>
      </header>
      {(contextSection.value==='setup'||contextSection.value==='summary')&&selectedRecord.value&&selectedRecord.value.runs.length>1&&
        <div class="run-version-picker">
          <label for="run-version">计算版本</label>
          <div class="run-version-actions">
            <select id="run-version" aria-label="计算版本" value={jobId.value} onChange={(e:Event)=>{deleteVersion.reset();selectRun((e.target as HTMLSelectElement).value);}} disabled={deleteVersion.isPending}>
              {selectedRecord.value.runs.map(run=><option key={run.id} value={run.id}>{jobVersionLabel(run)}</option>)}
            </select>
            {canDeleteRecord.value&&job&&<button type="button" class="btn secondary record-delete" aria-label="删除此版本"
              title={active(job.state)?'请先取消此计算并等待结束':'删除此版本'} disabled={active(job.state)||deleteVersion.isPending||deleteJob.isPending}
              onClick={()=>void requestVersionDeletion(job)}><Trash2 size={15} aria-hidden="true"/></button>}
          </div>
          {deleteVersion.variables?.id===jobId.value&&<Feedback error={deleteVersion.error}/>}
        </div>}
      {canSubmit.value&&contextSection.value==='setup'&&<div class="workbench-task-setup">
        <div class="setup-heading"><h2>任务配置</h2><span>区域 v{version.value ?? '—'}</span></div>
        {job&&<p class="setup-kind"><b>{calculationKinds.find(choice=>choice.value===job.kind)?.label??job.kind}</b></p>}
        {(snapshot.isPending||jobInput.isPending)&&<p role="status">正在读取原任务参数与场景…</p>}
        {snapshot.isError&&<p class="live-error" role="alert">任务对应的区域版本加载失败。<button type="button" onClick={()=>void snapshot.refetch()}>重试</button></p>}
        {jobId.value&&jobInput.isError&&<p class="live-error" role="alert">原任务参数读取失败。<button type="button" onClick={()=>void jobInput.refetch()}>重试</button></p>}
        {jobId.value&&jobInput.isSuccess&&!jobInput.data?.options&&<p class="live-error" role="alert">此任务没有可用的参数快照。</p>}
        {job&&version.value&&resultDocument&&jobInput.data?.options&&<SavedTaskSetup key={job.id} project={props.project} scene={scene.value} version={version.value} document={resultDocument}
            sourceJobId={job.id} recordBusy={active(selectedRecord.value?.latest.state??job.state)}
            kind={job.kind} original={jobInput.data.options} onSubmitted={(record,height)=>{
                if(!newCalculation.value&&jobId.value===job.id&&record.scene_id===job.scene_id&&record.scene_version===job.scene_version)showCalculation(record,height);
                else refresh();
            }}/>}
      </div>}
      {mode.value==='result'&&<section class="workbench-summary" hidden={contextSection.value!=='summary'}>
        <h3>{job ? taskNames[job.kind] ?? job.kind : '任务结果'}</h3><p>{status}</p>
        {active(job?.state ?? '')&&<>
          <progress aria-label="计算进度" max={100} value={job?.stage==='PREPARING_RADIO'?job.stageProgress??0:job?.progress??0}/>
          <button class="btn secondary" disabled={cancelRecord.isPending||job?.state==='CANCEL_REQUESTED'} onClick={()=>job&&requestCancel(job.id)}>取消任务</button>
        </>}
        {job?.error_message&&<p class="live-error" role="alert">{job.error_message}</p>}
        {cancelRecord.error&&<Feedback error={cancelRecord.error}/>}
        {detail.isError&&<><Feedback error={detail.error}/><button type="button" class="btn secondary" onClick={()=>void detail.refetch()}>重试</button></>}
        {job?.state==='SUCCEEDED'&&<details class="result-provenance"><summary>数据、算法与测试条件</summary>
          <dl class="result-facts">
            <dt>区域版本</dt><dd>v{job.scene_version}</dd>
            <dt>计算引擎</dt><dd>{provenance?.engine??'未记录'}</dd>
            <dt>场景尺寸</dt><dd>{snapshot.data?.document?`${snapshot.data.document.bounds.widthM.toFixed(0)} × ${snapshot.data.document.bounds.lengthM.toFixed(0)} m`:'未提供'}</dd>
            {conditions.map(([label,value])=><><dt key={label+'-label'}>{label}</dt><dd key={label}>{value}</dd></>)}
          </dl>
        </details>}
        <div id="result-layer-controls"/>
        {fleetJob.value&&<FleetResultContext key={fleetJob.value.id} job={fleetJob.value}>
          <FleetMonitor job={fleetJob.value} radioSource={fleetRadio.source.value} radioStatus={fleetRadio.status.value} onRetryRadio={fleetRadio.retry}
            time={replayTime} focus={focusedAircraft.value} onFocus={focusAircraft}/>
        </FleetResultContext>}
      </section>}
      {contextSection.value==='scene'&&<div class="workbench-scene-data">
        {mode.value==='browse'&&importOpen.value
          ? <RegionImport key={scene.value} project={props.project} forCalculation={!!newCalculation.value?.importing} scene={scene.value} version={selected.value?.current_version}
              onMapSelected={id=>{if(importOpen.value)setCityImportMap(id);}}
              drawnRange={cityDrawnRange.value} pickingRange={cityPickingRange.value}
              onPickRange={active=>{cityPickingRange.value=active;if(active)importStationPicking.value=false;}}
              currentDocument={snapshot.data?.version===selected.value?.current_version?snapshot.data?.document:undefined}
              stationPoint={importStationPoint.value} pickingStation={importStationPicking.value}
              onStationMap={state=>{importStationMap.value=state;}}
              onPickStation={active=>{importStationPicking.value=active;if(active)cityPickingRange.value=false;}}
              onClose={()=>resumeCalculationImport()}
              onSaved={(_id,saved)=>resumeCalculationImport(saved)}/>
          : <>
        {mode.value==='browse'&&<div class="region-subtabs" role="group" aria-label="场景数据面板">
          <button type="button" class="btn secondary" aria-pressed={regionSection.value==='overview'} onClick={()=>{regionSection.value='overview';}}>区域概览</button>
          <button type="button" class="btn secondary" aria-pressed={regionSection.value==='files'} onClick={()=>{regionSection.value='files';}}>文件管理</button>
        </div>}
        {(mode.value==='result'||regionSection.value==='overview')&&<>
        <Feedback error={snapshot.error}/><Feedback error={stationReloadError.value}/>
        {stationSaved.value!==undefined&&<p role="status">基站参数已保存 · v{stationSaved.value}</p>}
        {selected.value&&snapshot.data&&<RegionSummary key={`${scene.value}:${snapshot.data.version}`} project={props.project}
            snapshot={snapshot.data} currentVersion={latestSceneVersion.value} onSaved={onStationSaved}
            mapEditable={stationMapEditable.value} mapAction={stationMapAction.value} pickingStation={pickingStation.value}
            onStationFocus={trackStation}
            onPickStation={active=>{pickingStation.value=active&&stationMapEditable.value;}}
            onDraftMarkers={markers=>{stationDraftMarkers.value=stationMapEditable.value?markers:[];}}
            onOpenCurrent={()=>void reloadCurrentScene()} onReload={()=>void reloadCurrentScene()}/>}
        {mode.value==='result'&&!snapshot.isError&&!snapshot.data&&<p role="status">{snapshot.isPending?'正在读取任务对应的场景数据…':'此任务的场景数据不可用。'}</p>}
        {mode.value==='browse'&&!scene.value&&<p>从左侧选择已有区域，或导入地图后选择一个仿真区域。</p>}
        </>}
        {mode.value==='browse'&&regionSection.value==='files'&&
        <details><summary>高级导入与文件管理</summary><form onSubmit={(e:Event)=>{e.preventDefault();saveScene.mutate();}}>
          <label>场景 JSON<textarea required rows={8} value={sceneJson.value} onChange={(e:Event)=>setSceneJson((e.target as HTMLTextAreaElement).value)}/></label>
          <Feedback error={saveScene.error}/><button disabled={saveScene.isPending}>导入配置</button>
        </form><BuildingAssets project={props.project} scene={scene.value} version={selected.value?.current_version}/></details>
        }
        </>}
      </div>}
    </aside>
    {canSubmit.value&&draft&&<NewCalculationDialog suspended={draft.importing} project={props.project} scene={draft.scene} version={draft.version} regionName={draft.name}
        scenes={scenes.data?.rows??[]} scenesLoading={scenes.isPending} scenesError={scenes.error} onReloadScenes={()=>void scenes.refetch()}
        kind={draft.kind} onKindChange={kind=>{if(newCalculation.value)newCalculation.value={...newCalculation.value,kind};missionPreview.value=null;}}
        onSelectRegion={selectCalculationRegion} onImportRegion={openImport}
        onClose={closeNewCalculation} onPreview={mission=>{if(newCalculation.value===draft)missionPreview.value=mission;}}
        onSubmitted={(record,height)=>{
            if(newCalculation.value===draft&&record.scene_id===draft.scene&&record.scene_version===draft.version){closeNewCalculation();showCalculation(record,height);}
            else refresh();
        }}/>}
    {canReplan.value&&replanAt.value!==null&&fleetJob.value&&snapshot.data&&fleetInput.value?.radio_job_id&&lastReplanSecond.value!==null&&
      <FleetContinuation key={fleetJob.value.id} project={props.project} job={fleetJob.value} input={fleetInput.value.options} radioJobId={fleetInput.value.radio_job_id}
        document={snapshot.data.document} initialSecond={replanAt.value} lastSecond={lastReplanSecond.value} onClose={()=>{replanAt.value=null;}}
        onSubmitted={record=>{
          if(mode.value==='result'&&jobId.value===job?.id&&scene.value===record.scene_id&&version.value===record.scene_version)openJob(record);
          replanAt.value=null;refresh();
        }}/>}
    </div>;
    };
}, { name: "ProjectWorkbench", props: ["project", "projectName", "ownerId", "onSelectProject", "projectControls", "grants"], inheritAttrs: false });
