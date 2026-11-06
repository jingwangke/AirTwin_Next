import { AppDialog, confirmDialog } from '../components/AppDialog';
import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../composables/lifecycle';
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { spring, login, logout, pid, active, states, type Captcha, type Job, type Page, type Project, type Scene } from '../api/spring';
import { LoginArtwork } from '../components/LoginArtwork';
import { useJobEvents } from '../api/useJobEvents';
import { JobOutcome } from '../components/JobOutcome';
import { TaskId } from '../components/TaskId';
import { BuildingAssets } from '../components/BuildingAssets';
import { RegionSummary } from '../components/RegionSummary';
import { RegionImport } from '../components/RegionImport';

import { QuickRadio, RadioJobLabel } from '../components/QuickRadio';
import { TaskSetup } from '../components/TaskSetup';
import { Layers, Map, Plus, RefreshCw, LogOut, Moon, Sun, FolderOpen, Trash2, Square } from "lucide-vue-next";
import './live.css';
import type { SceneDocument } from '../api/buildingGeometry';
const BuildingScene = defineAsyncComponent(() => import('../components/BuildingScene'));
const taskNames: Record<string, string> = { RADIO_MAP: '无线覆盖', FLEET_PLAN: '航线规划', VALIDATE_SCENE: '区域校验' };
const message = (e: unknown) => e instanceof Error ? e.message : '操作失败';
const Feedback = defineComponent((props: {
    error: unknown;
}, { slots }) => {
    return () => {
        return props.error ? <p role="alert" class="live-error">{message(props.error)}</p> : null;
    };
}, { name: "Feedback", props: ["error"], inheritAttrs: false });
export const LivePage = defineComponent((props: {}, { slots }) => {
    const signedIn = shallowRef(false), setSignedIn = (next: typeof signedIn.value | ((previous: typeof signedIn.value) => typeof signedIn.value)) => { signedIn.value = typeof next === "function" ? (next as (previous: typeof signedIn.value) => typeof signedIn.value)(signedIn.value) : next; };
    const dark = shallowRef(false), setDark = (next: typeof dark.value | ((previous: typeof dark.value) => typeof dark.value)) => { dark.value = typeof next === "function" ? (next as (previous: typeof dark.value) => typeof dark.value)(dark.value) : next; };
    const cache = useQueryClient();
    watchLifecycle(() => { const end = () => { setSignedIn(false); cache.clear(); }; window.addEventListener('airtwin-signout', end); return () => window.removeEventListener('airtwin-signout', end); }, () => [cache]);
    return () => {
        return <div class="live-theme" data-theme={dark.value ? 'dark' : 'light'}><AppDialog /><button class="theme-toggle" aria-label={dark.value ? '切换浅色主题' : '切换深色主题'} onClick={async () => setDark(!dark.value)}>{dark.value ? <Sun size={16}/> : <Moon size={16}/>}</button>{signedIn.value ? <LiveWorkspace /> : <Login onLogin={() => setSignedIn(true)}/>}</div>;
    };
}, { name: "LivePage", props: [], inheritAttrs: false });
const Login = defineComponent((props: {
    onLogin: () => void;
}, { slots }) => {
    const username = shallowRef(''), setUsername = (next: typeof username.value | ((previous: typeof username.value) => typeof username.value)) => { username.value = typeof next === "function" ? (next as (previous: typeof username.value) => typeof username.value)(username.value) : next; }, password = shallowRef(''), setPassword = (next: typeof password.value | ((previous: typeof password.value) => typeof password.value)) => { password.value = typeof next === "function" ? (next as (previous: typeof password.value) => typeof password.value)(password.value) : next; }, code = shallowRef(''), setCode = (next: typeof code.value | ((previous: typeof code.value) => typeof code.value)) => { code.value = typeof next === "function" ? (next as (previous: typeof code.value) => typeof code.value)(code.value) : next; };
    const captcha = reactive(useQuery(computed(() => ({ queryKey: ['live-captcha'], queryFn: ({ signal }: {
            signal: AbortSignal;
        }) => spring<Captcha>('/captchaImage', { signal }), retry: false, staleTime: 0 }))));
    const submit = reactive(useMutation({ mutationFn: () => login(username.value, password.value, code.value, captcha.data?.uuid ?? ''), onSuccess: () => { setPassword(''); props.onLogin(); }, onError: () => { setCode(''); void captcha.refetch(); } }));
    return () => {
        return <main class="page-state live-login login-portal"><LoginArtwork /><div class="login-form-wrap"><form class="state-card live-form" onSubmit={(e: any) => {
                e.preventDefault();
                if (!submit.isPending)
                    submit.mutate();
            }}>
    <div class="login-mark"><Layers size={26}/><span>AirTwin</span></div><div class="eyebrow">低空数字孪生系统</div><h1>登录工作空间</h1><p>管理区域数据，计算无线覆盖与飞行航线。</p>
    <label>账号<input autocomplete="username" required value={username.value} onInput={(e: any) => setUsername(e.target.value)}/></label>
    <label>密码<input type="password" autocomplete="current-password" required value={password.value} onInput={(e: any) => setPassword(e.target.value)}/></label>
    {captcha.data?.captchaEnabled && <><button type="button" aria-label="刷新验证码" onClick={async () => void captcha.refetch()} disabled={captcha.isFetching}><img alt="登录验证码" src={`data:image/png;base64,${captcha.data.img}`}/></button><label>验证码<input required autocomplete="off" value={code.value} onInput={(e: any) => setCode(e.target.value)}/></label></>}
    <Feedback error={captcha.error || submit.error}/><button class="btn primary" disabled={!captcha.data || captcha.isFetching || submit.isPending}>{submit.isPending ? '正在登录…' : '登录'}</button>
    {captcha.isError && <button type="button" onClick={async () => void captcha.refetch()}>重试连接</button>}
  </form></div></main>;
    };
}, { name: "Login", props: ["onLogin"], inheritAttrs: false });
const LiveWorkspace = defineComponent((props: {}, { slots }) => {
    const cache = useQueryClient();
    const project = shallowRef(''), setProject = (next: typeof project.value | ((previous: typeof project.value) => typeof project.value)) => { project.value = typeof next === "function" ? (next as (previous: typeof project.value) => typeof project.value)(project.value) : next; }, name = shallowRef(''), setName = (next: typeof name.value | ((previous: typeof name.value) => typeof name.value)) => { name.value = typeof next === "function" ? (next as (previous: typeof name.value) => typeof name.value)(name.value) : next; };
    const creating = shallowRef(false), setCreating = (next: typeof creating.value | ((previous: typeof creating.value) => typeof creating.value)) => { creating.value = typeof next === "function" ? (next as (previous: typeof creating.value) => typeof creating.value)(creating.value) : next; };
    const projects = reactive(useQuery(computed(() => ({ queryKey: ['live-projects'], queryFn: ({ signal }: {
            signal: AbortSignal;
        }) => spring<Page<Project>>('/airtwin/projects?size=100', { signal }), retry: false }))));
    watchLifecycle(() => {
        if (projects.data && !project.value && projects.data.rows.length)
            setProject(projects.data.rows[0].id);
    }, () => [projects.data, project.value]);
    const create = reactive(useMutation({ mutationFn: () => {
            if (!name.value.trim())
                throw new Error('请输入项目名称');
            return spring<Project>('/airtwin/projects', { method: 'POST', body: JSON.stringify({ name: name.value.trim() }) });
        }, onSuccess: p => { setProject(p.id); setName(''); setCreating(false); void cache.invalidateQueries({ queryKey: ['live-projects'] }); } }));
    const removeProject = reactive(useMutation({
        mutationFn: async (p: Project) => {
            const summary = await spring<{jobs:number;scenes:number;assets:number;activeJobs:number}>(`${pid(p.id)}/deletion-summary`);
            if (summary.activeJobs > 0) throw new Error('该项目还有活动任务，请先在计算记录中取消任务并等待停止。');
            const accepted = await confirmDialog(`永久删除项目“${p.name}”？将删除 ${summary.scenes} 个区域、${summary.jobs} 条记录、${summary.assets} 个文件。此操作不可恢复。`);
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
    const projectControls = computed(() => <section class="project-controls" aria-label="项目管理"><div class="side-head"><b>项目</b><button type="button" aria-label="刷新项目列表" onClick={async () => void projects.refetch()} disabled={projects.isFetching}><RefreshCw size={14}/></button></div><label>当前项目<select aria-label="选择项目" value={project.value} disabled={projects.isPending} onChange={(e: any) => setProject(e.target.value)}><option value="" disabled>{projects.isPending ? '加载项目…' : '暂无项目'}</option>{projects.data?.rows.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><Feedback error={projects.error || removeProject.error}/><div class="project-action-row"><button type="button" class="project-action" aria-expanded={creating.value} onClick={async () => { setCreating(!creating.value); create.reset(); }}><Plus size={14}/><span>新建项目</span></button><button type="button" class="project-action project-delete" disabled={!project.value || removeProject.isPending} onClick={async () => { const p=projects.data?.rows.find(p=>p.id===project.value); if(p) removeProject.mutate(p); }}><Trash2 size={14}/><span>删除项目</span></button></div>{creating.value && <form onSubmit={(e: any) => {
                e.preventDefault();
                if (!create.isPending)
                    create.mutate();
            }}><label>项目名称<input autofocus required maxlength={100} value={name.value} onInput={(e: any) => setName(e.target.value)} placeholder="例如：五山校区研究"/></label><Feedback error={create.error}/><div class="live-actions"><button class="btn primary" disabled={create.isPending || !name.value.trim()}>{create.isPending ? '创建中…' : '创建并进入'}</button><button type="button" disabled={create.isPending} onClick={async () => setCreating(false)}>取消</button></div></form>}</section>);
    return () => {
        return <div class="app-shell live-shell">
    <header class="topbar"><div class="brand"><Layers size={32}/><b class="brand-name">AirTwin</b><span class="brand-caption">低空数字孪生系统</span></div>
      <span class="top-spacer"/><span class="env-chip">工作空间</span><button class="btn secondary" disabled={signout.isPending} onClick={async () => signout.mutate()}><LogOut size={15}/><span>退出</span></button></header>
    <nav class="workflow" aria-label="工作流程"><span>工作台</span><span class="breadcrumb-slash">/</span><span>区域与仿真</span><span class="workflow-spacer"/><span class="workflow-note">数据导入 · 覆盖分析 · 航线规划</span></nav>
    {project.value ? <ProjectWorkbench key={project.value} project={project.value} projectControls={projectControls.value}/> : <div class="workspace"><aside class="sidebar live-scroll">{projectControls.value}<div class="side-section">项目资源</div><p>项目创建后，可导入区域并查看计算记录。</p></aside><main class="center no-task"><header class="canvas-toolbar"><Map size={16}/> 区域工作空间</header><section class="map-panel"><div class="map-placeholder"><FolderOpen size={28}/><h2>{projects.isPending ? '正在加载工作台' : projects.isError ? '项目列表暂时不可用' : '工作台已就绪'}</h2><p>{projects.isPending ? '正在读取已有项目。' : projects.isError ? '请在左侧重试加载项目。' : '从左侧新建项目，再导入建筑和基站。'}</p></div></section><div class="live-scroll"><h2 class="result-heading">任务详情</h2><p>尚无计算任务。</p></div></main><aside class="inspector live-scroll"><h3>区域与仿真</h3><p>创建项目后，即可导入仿真区域、计算无线覆盖和规划航线。</p></aside></div>}
    <footer class="statusbar"><span>AirTwin 仿真平台</span><span>仿真结果仅供研究分析，不作为飞行放行依据。</span><Feedback error={signout.error}/></footer>
  </div>;
    };
}, { name: "LiveWorkspace", props: [], inheritAttrs: false });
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
    projectControls: VNodeChild;
}, { slots }) => {
    const cache = useQueryClient(), root = computed(() => pid(props.project));
    const view = shallowRef<'scene' | 'result'>('scene'), setView = (next: typeof view.value | ((previous: typeof view.value) => typeof view.value)) => { view.value = typeof next === "function" ? (next as (previous: typeof view.value) => typeof view.value)(view.value) : next; };
    const quickTarget = shallowRef<{
        id: string;
        height: number;
    } | null>(null), setQuickTarget = (next: typeof quickTarget.value | ((previous: typeof quickTarget.value) => typeof quickTarget.value)) => { quickTarget.value = typeof next === "function" ? (next as (previous: typeof quickTarget.value) => typeof quickTarget.value)(quickTarget.value) : next; };
    const scene = shallowRef(''), setScene = (next: typeof scene.value | ((previous: typeof scene.value) => typeof scene.value)) => { scene.value = typeof next === "function" ? (next as (previous: typeof scene.value) => typeof scene.value)(scene.value) : next; }, jobId = shallowRef(''), setJobId = (next: typeof jobId.value | ((previous: typeof jobId.value) => typeof jobId.value)) => { jobId.value = typeof next === "function" ? (next as (previous: typeof jobId.value) => typeof jobId.value)(jobId.value) : next; }, page = shallowRef(1), setPage = (next: typeof page.value | ((previous: typeof page.value) => typeof page.value)) => { page.value = typeof next === "function" ? (next as (previous: typeof page.value) => typeof page.value)(page.value) : next; };
    const kind = shallowRef('RADIO_MAP'), setKind = (next: typeof kind.value | ((previous: typeof kind.value) => typeof kind.value)) => { kind.value = typeof next === "function" ? (next as (previous: typeof kind.value) => typeof kind.value)(kind.value) : next; };
    const grid = shallowRef('25'), setGrid = (next: typeof grid.value | ((previous: typeof grid.value) => typeof grid.value)) => { grid.value = typeof next === "function" ? (next as (previous: typeof grid.value) => typeof grid.value)(grid.value) : next; }, sectorPower = computed(() => true);
    const sceneJson = shallowRef(''), setSceneJson = (next: typeof sceneJson.value | ((previous: typeof sceneJson.value) => typeof sceneJson.value)) => { sceneJson.value = typeof next === "function" ? (next as (previous: typeof sceneJson.value) => typeof sceneJson.value)(sceneJson.value) : next; };
    const importOpen = shallowRef(false), setImportOpen = (next: typeof importOpen.value | ((previous: typeof importOpen.value) => typeof importOpen.value)) => { importOpen.value = typeof next === "function" ? (next as (previous: typeof importOpen.value) => typeof importOpen.value)(importOpen.value) : next; };
    watchLifecycle(() => setImportOpen(false), () => [scene.value]);
    const initialRegionSelected = shallowRef(false);
    const scenes = reactive(useQuery(computed(() => ({ queryKey: ['live-scenes', props.project], queryFn: ({ signal }: {
            signal: AbortSignal;
        }) => loadScenes(root.value,signal), retry: false }))));
    watchLifecycle(() => {
        // Each project mounts a fresh workbench. Wait for its refreshed list, then
        // select once: later refreshes must not override the user's selection.
        if (initialRegionSelected.value || !scenes.isSuccess || scenes.isFetching)
            return;
        initialRegionSelected.value = true;
        // SceneService orders by created_at DESC, id DESC (latest import first).
        const latest = scenes.data.rows[0];
        if (!scene.value && latest) {
            setScene(latest.id);
            setView('scene');
            setJobId('');
        }
    }, () => [scenes.isSuccess, scenes.isFetching, scenes.data, scene.value]);
    const scope=shallowRef<'current'|'history'|'project'>('current');
    const pinnedVersion=shallowRef<number>();
    const selected = computed(() => scenes.data?.rows.find(s => s.id === scene.value));
    const version=computed(()=>pinnedVersion.value ?? selected.value?.current_version);
    const inspecting=shallowRef(false);
    const historical=computed(()=>!!selected.value && version.value!==selected.value.current_version);
    const filter=computed(()=> scope.value==='project' ? '' : !scene.value || !selected.value ? 'disabled' :
        '&sceneId='+encodeURIComponent(scene.value)+(scope.value==='current'?'&sceneVersion='+selected.value.current_version:''));
    function currentRegion(id:string) {
        inspecting.value=false;pinnedVersion.value=undefined; setScene(id); setPage(1); setJobId('');setQuickTarget(null);setView('scene');
    }
    function openJob(j:Job) {
        if(!j.scene_id || !j.scene_version)return;
        initialRegionSelected.value=true;
        inspecting.value=true;pinnedVersion.value=j.scene_version;setScene(j.scene_id);setKind(j.kind);setJobId(j.id);setQuickTarget(null);
        setView(j.kind==='RADIO_MAP' && j.state==='SUCCEEDED'?'scene':'result');
    }
    const eventsConnected = useJobEvents(() => props.project, () => page.value, () => jobId.value,()=>filter.value);
    const jobs = reactive(useQuery(computed(() => ({ queryKey: ['live-jobs', props.project, page.value,filter.value], enabled:filter.value!=='disabled',queryFn: ({ signal }: {signal:AbortSignal}) =>
        spring<Page<Job>>(`${root.value}/jobs?page=${page.value}&size=20${filter.value}`, { signal }), retry:false,refetchInterval:eventsConnected.value?false:15000,refetchIntervalInBackground:false }))));
    const snapshot = reactive(useQuery(computed(() => ({ queryKey: ['live-scene', props.project, scene.value, version.value], enabled: !!version.value,
        queryFn: ({ signal }: {
            signal: AbortSignal;
        }) => spring<{
            version: number;
            document: SceneDocument;
        }>(`${root.value}/scenes/${encodeURIComponent(scene.value)}?version=${version.value}`, { signal }), retry: false }))));
    const detail = reactive(useQuery(computed(() => ({ queryKey: ['live-job', props.project, jobId.value], enabled: !!jobId.value, queryFn: ({ signal }: {
            signal: AbortSignal;
        }) => spring<Job>(`${root.value}/jobs/${encodeURIComponent(jobId.value)}/result`, { signal }), retry: false, refetchInterval: (q: {state:{error:unknown;data?:Job}}) => q.state.error || (!eventsConnected.value && q.state.data && active(q.state.data.state)) ? 15000 : false, refetchIntervalInBackground: false }))));
    const result = computed(() => detail.data?.result as {
        layers?: {
            heightM: number;
        }[];
    } | undefined);
    const displayResult = computed(() => quickTarget.value?.id === jobId.value && Array.isArray(result.value?.layers) ? { ...result.value, layers: result.value.layers.filter(l => l.heightM === quickTarget.value!.height) } : result.value);
    const refresh = () => { void cache.invalidateQueries({ queryKey: ['live-jobs', props.project] }); void cache.invalidateQueries({ queryKey: ['live-job', props.project, jobId.value] }); };
    const cancel = reactive(useMutation({ mutationFn: () => spring(`${root.value}/jobs/${encodeURIComponent(jobId.value)}/cancel`, { method: 'POST' }), onSuccess: refresh }));
    const deleteJob = reactive(useMutation({
        mutationFn: (id: string) => spring(`${root.value}/jobs/${encodeURIComponent(id)}`, {method:'DELETE'}),
        onSuccess: async (_data,id) => {
            if(jobId.value===id) currentRegion(scene.value);
            await cache.cancelQueries({queryKey:['live-job',props.project,id]});
            cache.removeQueries({predicate:q=>q.queryKey.includes(id)});
            if(jobs.data?.rows.length===1 && page.value>1) setPage(page.value-1);
            refresh();
        },
    }));
    const cancelRecord = reactive(useMutation({mutationFn:(id:string)=>spring(`${root.value}/jobs/${encodeURIComponent(id)}/cancel`,{method:'POST'}),onSuccess:refresh}));
    const saveScene = reactive(useMutation({ mutationFn: () => spring<Scene>(`${root.value}/scenes`, { method: 'POST', body: JSON.stringify(JSON.parse(sceneJson.value) as unknown) }), onSuccess: s => { setScene(s.id); setSceneJson(''); void cache.invalidateQueries({ queryKey: ['live-scenes', props.project] }); } }));
    return () => {
        return <div class="workspace">
    <aside class="sidebar live-scroll">{props.projectControls}<div class="side-head"><b>项目资源</b><button aria-label="刷新区域与任务" onClick={async () => { void scenes.refetch(); refresh(); }}><RefreshCw size={14}/></button></div>
      <label>仿真区域<select value={scene.value} onChange={(e: any) => { initialRegionSelected.value = true; currentRegion(e.target.value); }}><option value="">选择区域</option>{scenes.data?.rows.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <Feedback error={scenes.error}/><button class="import-trigger" onClick={async () => setImportOpen(true)}><Plus size={15}/> 导入区域</button><div class="side-section">计算记录 · {jobs.data?.total ?? '—'}</div><label>记录范围<select value={scope.value} onChange={(e:any)=>{scope.value=e.target.value;currentRegion(scene.value)}}><option value="current">当前区域 · 最新版本</option><option value="history">当前区域 · 全部版本</option><option value="project">整个项目</option></select></label><Feedback error={jobs.error || deleteJob.error || cancelRecord.error}/>
      <div class="queue">{jobs.data?.rows.map(j => <div class={`queue-card ${j.id === jobId.value ? 'on' : ''}`} key={j.id}><button type="button" class="task-select" onClick={async () => { openJob(j); }}><b>{taskNames[j.kind] ?? j.kind}</b>{scope.value!=='current' && <small>{scenes.data?.rows.find(s=>s.id===j.scene_id)?.name ?? j.scene_id} · v{j.scene_version}</small>}<RadioJobLabel project={props.project} job={j}/><span>{states[j.state] ?? j.state} · {j.progress}%</span></button><details class="record-actions"><summary>任务编号</summary><TaskId id={j.id}/></details>{active(j.state) ? <button type="button" class="record-icon-action" title="取消任务" aria-label={`取消${taskNames[j.kind] ?? j.kind}任务`} disabled={cancelRecord.isPending} onClick={async () => { if(await confirmDialog("取消该计算任务？")) cancelRecord.mutate(j.id); }}><Square size={14}/></button> : <button type="button" class="record-icon-action record-delete" title="删除记录" aria-label={`删除${taskNames[j.kind] ?? j.kind}记录`} disabled={deleteJob.isPending} onClick={async () => { if(await confirmDialog("永久删除该计算记录及结果？被航线规划引用的结果不能删除。")) deleteJob.mutate(j.id); }}><Trash2 size={14}/></button>}</div>)}</div>
      <div class="live-actions"><button disabled={page.value === 1} onClick={async () => setPage(page.value - 1)}>上一页</button><span>{page.value}</span><button disabled={!jobs.data || page.value * 20 >= jobs.data.total} onClick={async () => setPage(page.value + 1)}>下一页</button></div>
    </aside>
    <main class={`center ${jobId.value ? 'has-task' : 'no-task'}`}><header class="canvas-toolbar"><div><Map size={16}/><b>{selected.value?.name || scene.value || '区域工作空间'}{version.value && ' · v'+version.value}</b>{historical.value && <button onClick={()=>currentRegion(scene.value)}>历史快照 · 返回最新版本</button>}</div><div class="view-switch" role="group" aria-label="视图切换"><button aria-pressed={view.value === 'scene'} onClick={async () => setView('scene')}>三维叠加</button><button aria-pressed={view.value === 'result'} onClick={async () => setView('result')}>任务结果</button></div></header><section class="map-panel"><div class="map-simulation-dock" aria-label="地图显示与仿真">{inspecting.value && <div class="simulation-main-row"><b>{taskNames[kind.value] ?? kind.value}</b>{detail.data && <RadioJobLabel project={props.project} job={detail.data}/>}<button class="btn secondary" onClick={()=>currentRegion(scene.value)}>返回当前区域计算</button></div>}{!inspecting.value && !historical.value && <div class="simulation-main-row"><label>任务类型<select value={kind.value} onChange={(e: any) => { setKind(e.target.value); }}><option value="RADIO_MAP">无线覆盖分析</option><option value="FLEET_PLAN">多机航线规划</option><option value="VALIDATE_SCENE">区域数据校验</option></select></label>{kind.value === 'RADIO_MAP' && selected.value && snapshot.data && <QuickRadio key={`${scene.value}/${selected.value.current_version}`} project={props.project} scene={scene.value} version={selected.value.current_version} document={snapshot.data.document} grid={grid.value} onGridChange={value => { setGrid(value); }} power={sectorPower.value} onOpen={(job, height) => { setQuickTarget({ id: job.id, height }); setJobId(job.id); setView('scene'); refresh(); }}/>}</div>}<div id="simulation-display-controls"/>{!inspecting.value && !historical.value && kind.value !== 'RADIO_MAP' && selected.value && snapshot.data && <TaskSetup key={`${scene.value}/${selected.value.current_version}/${kind.value}`} project={props.project} scene={scene.value} version={selected.value.current_version} document={snapshot.data.document} kind={kind.value} onSubmitted={job => { setJobId(job.id); setQuickTarget(null); setView('result'); refresh(); }}/>}</div>{jobId.value && (detail.isPending || detail.isError) ? <div class="scene-message">{detail.isError ? message(detail.error) : '正在读取任务…'}</div> : detail.data && (view.value==='result' || detail.data.state!=='SUCCEEDED') ? <JobOutcome key={jobId.value} job={detail.data} value={displayResult.value}/> : view.value === 'scene' && scene.value ? snapshot.isPending ? <div class="scene-message">正在加载区域…</div> : snapshot.isError ? <div class="scene-message" role="alert">{message(snapshot.error)}<button class="btn secondary" onClick={async () => void snapshot.refetch()}>重试</button></div> : snapshot.data ? <Suspense><BuildingScene key={`${props.project}/${scene.value}/${snapshot.data.version}`} project={props.project} document={snapshot.data.document} version={snapshot.data.version} radioJobId={jobId.value} radioResult={detail.data?.state === 'SUCCEEDED' && detail.data.kind === 'RADIO_MAP' && detail.data.scene_id === scene.value && detail.data.scene_version === snapshot.data.version ? displayResult.value : undefined}/></Suspense> : null : <div class="map-placeholder"><Map size={24} strokeWidth={1.5} class="empty-map-icon"/><h2>{selected.value ? '区域已就绪' : '尚未选择仿真区域'}</h2><p>{selected.value ? '配置计算高度与网格间距，生成无线覆盖结果。' : '从左侧选择区域，或导入建筑和基站文件。'}</p>{selected.value ? <button class="btn secondary" onClick={()=>setView('scene')}>查看区域地图</button> : <button class="btn primary" onClick={()=>setImportOpen(true)}>导入区域</button>}</div>}</section>
      <section class="live-scroll"><h2 class="result-heading">任务详情</h2>{!jobId.value && <p>选择计算记录，或在地图工具栏开始任务。</p>}<Feedback error={detail.error || cancel.error}/>{detail.data && <><p>{states[detail.data.state] ?? detail.data.state} · {detail.data.progress}%</p><progress max={100} value={detail.data.progress}/><Feedback error={detail.data.error_message ? new Error(detail.data.error_message) : null}/>{active(detail.data.state) && <button disabled={cancel.isPending} onClick={async () => {
                        if (await confirmDialog('取消当前任务？'))
                            cancel.mutate();
                    }}>取消任务</button>}{detail.data.kind === 'VALIDATE_SCENE' && detail.data.state === 'SUCCEEDED' && <p>数据校验完成。建筑 {(detail.data.result as {
                        buildingCount?: number;
                    })?.buildingCount ?? '—'} 个，基站 {(detail.data.result as {
                        stationCount?: number;
                    })?.stationCount ?? '—'} 个。</p>}<button onClick={async () => void detail.refetch()}>刷新状态</button>{detail.data.result != null && <details><summary>结果详情与警告</summary><pre>{JSON.stringify(detail.data.result, null, 2).slice(0, 12000)}</pre><p>仅预览前12,000字符。</p></details>}</>}</section>
    </main>
    <aside class="inspector live-scroll"><h2 class="result-heading">区域数据</h2><Feedback error={snapshot.error}/>{selected.value && snapshot.data && <RegionSummary project={props.project} document={snapshot.data.document} version={snapshot.data.version}/>}
      {!historical.value && <><details key={scene.value} open={!selected.value || importOpen.value} onToggle={(e: any) => {
                if (selected.value)
                    setImportOpen(e.currentTarget.open);
            }}><summary>导入 / 替换数据</summary><RegionImport project={props.project} scene={scene.value} version={selected.value?.current_version} onSaved={id => { currentRegion(id); setImportOpen(false); }}/></details>
      <details><summary>高级导入与文件管理</summary><form onSubmit={(e: any) => { e.preventDefault(); saveScene.mutate(); }}><label>场景 JSON<textarea required rows={8} value={sceneJson.value} onChange={(e: any) => setSceneJson(e.target.value)}/></label><Feedback error={saveScene.error}/><button disabled={saveScene.isPending}>导入配置</button></form><BuildingAssets project={props.project} scene={scene.value} version={selected.value?.current_version}/></details></>}
    </aside></div>;
    };
}, { name: "ProjectWorkbench", props: ["project", "projectControls"], inheritAttrs: false });
