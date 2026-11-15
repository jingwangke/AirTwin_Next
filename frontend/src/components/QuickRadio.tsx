import { defineComponent, shallowRef, computed, reactive } from 'vue';
import { watchLifecycle } from '../composables/lifecycle';
import { useMutation, useQuery } from "@tanstack/vue-query";
import { spring, pid, type Job, type Page } from '../api/spring';
import { radioPreflight, type RadioScene } from '../api/radioPreflight';
import { sameRadioOptions } from '../api/radioReuse';
import { RADIO_LAYER_SCHEMA_VERSION } from '../api/radioResultData';
import { jobTimeMillis } from '../api/jobTime';
export const RadioJobLabel = defineComponent((props: {
    project: string;
    job: Job;
}, { slots }) => {
    const input = reactive(useQuery(computed(() => ({ queryKey: ['radio-input', props.project, props.job.id], enabled: props.job.kind === 'RADIO_MAP', queryFn: () => spring<{
            options: Record<string, unknown>;
        }>(`${pid(props.project)}/jobs/${props.job.id}/input`), staleTime: Infinity, retry: false }))));
    const o = computed(() => input.data?.options);
    return () => {
        return o.value ? <span>{Array.isArray(o.value.heightsM) ? o.value.heightsM.join(' / ') : '—'} 米 · 网格 {String(o.value.gridResolutionM ?? 10)} 米 · v{props.job.scene_version}</span> : null;
    };
}, { name: "RadioJobLabel", props: ["project", "job"], inheritAttrs: false });
export const QuickRadio = defineComponent((props: {
    project:string; scene:string; version:number; document:RadioScene;
    onOpen:(job:Job,height:number)=>void;
})=>{
    const height=shallowRef('1.5'), grid=shallowRef('25');
    const check=computed(()=>{
        try {
            const value=radioPreflight(props.document,height.value,grid.value,true);
            return {value,error:value.error};
        } catch(e) { return {error:e instanceof Error?e.message:'参数无效'}; }
    });
    const signature=computed(()=>check.value.error?'':JSON.stringify(check.value.value!.options));
    const settled=shallowRef('');
    watchLifecycle(()=>{
        settled.value='';
        const timer=setTimeout(()=>{settled.value=signature.value;},350);
        return ()=>clearTimeout(timer);
    },()=>[signature.value]);
    const root=computed(()=>pid(props.project));
    const elapsed=(job:Job)=>{
        const ms=jobTimeMillis(job.updated_at)-jobTimeMillis(job.created_at);
        return Number.isFinite(ms)&&ms>=0?Math.round(ms/1000):undefined;
    };
    async function find(options:NonNullable<typeof check.value.value>['options'],signal?:AbortSignal) {
        const heights=options.heightsM, params=new URLSearchParams({kind:'RADIO_MAP',sceneId:props.scene,sceneVersion:String(props.version),size:'100'});
        let running:Job|undefined;
        let referenceSeconds:number|undefined;
        for(let page=1;;page++){
            params.set('page',String(page));
            const list=await spring<Page<Job>>(`${root.value}/jobs?${params}`,{signal});
            for(const job of list.rows) {
                if(job.scene_id!==props.scene||job.scene_version!==props.version||!['SUCCEEDED','QUEUED','RUNNING'].includes(job.state))continue;
                const input=await spring<{options:Record<string,unknown>}>(`${root.value}/jobs/${encodeURIComponent(job.id)}/input`,{signal});
                const exact=heights.every(h=>sameRadioOptions(input.options,h,options.gridResolutionM,options.includeSectorPower));
                const layers=input.options.heightsM;
                const comparable=!exact&&referenceSeconds===undefined&&job.state==='SUCCEEDED'&&Array.isArray(layers)&&layers.length===heights.length&&
                    sameRadioOptions(input.options,layers[0],options.gridResolutionM,options.includeSectorPower)&&elapsed(job)!==undefined;
                if(!exact&&!comparable)continue;
                if(job.state!=='SUCCEEDED'){running??=job;continue;}
                const completed=await spring<Job>(`${root.value}/jobs/${encodeURIComponent(job.id)}/result`,{signal});
                const result=completed.result as {engine?:string;radioLayerSchemaVersion?:number;layers?:{heightM:number}[]}|undefined;
                if(result?.engine!=='sionna-rt-2.0.1-cpu'||result.radioLayerSchemaVersion!==RADIO_LAYER_SCHEMA_VERSION)continue;
                if(exact&&heights.every(h=>result.layers?.some(l=>l.heightM===h)))return {match:completed,referenceSeconds};
                if(comparable)referenceSeconds=elapsed(completed)??elapsed(job);
            }
            if(page*100>=list.total||!list.rows.length)return {match:running??null,referenceSeconds};
        }
    }
    const lookup=reactive(useQuery(computed(()=>({
        queryKey:['radio-reuse',props.project,props.scene,props.version,settled.value],
        enabled:!!settled.value&&settled.value===signature.value,
        queryFn:({signal}:{signal:AbortSignal})=>find(JSON.parse(settled.value),signal),retry:false,
    }))));
    const checked=computed(()=>settled.value===signature.value&&lookup.isSuccess?lookup.data:undefined);
    const action=reactive(useMutation({mutationFn:async(options:NonNullable<typeof check.value.value>['options'])=>{
        const {match}=await find(options);
        if(match)return match;
        return spring<Job>(`${root.value}/jobs`,{method:'POST',body:JSON.stringify({
            sceneId:props.scene,sceneVersion:props.version,kind:'RADIO_MAP',requestKey:crypto.randomUUID(),options,
        })});
    },onSuccess:(job,options)=>props.onOpen(job,options.heightsM[0])}));
    return ()=>{
        const data=check.value.value, match=checked.value?.match, h=data?.options.heightsM[0];
        const waiting=!!signature.value&&(settled.value!==signature.value||lookup.isFetching);
        const oldTime=match?.state==='SUCCEEDED'?elapsed(match):undefined;
        return <form class="quick-radio radio-preflight" onSubmit={(e:Event)=>{
            e.preventDefault();
            if(!data||check.value.error||waiting||match!==null||action.isPending)return;
            action.mutate(data.options);
        }}>
            <label>高度（米，逗号分隔）<input type="text" required placeholder="例如 1.5, 60, 100" value={height.value} disabled={action.isPending} onInput={(e:Event)=>{height.value=(e.target as HTMLInputElement).value;action.reset();}}/></label>
            <label>网格间距（米）<input type="number" required min="1" max="1000" step="any" value={grid.value} disabled={action.isPending} onInput={(e:Event)=>{grid.value=(e.target as HTMLInputElement).value;action.reset();}}/></label>
            {data&&<dl class="result-facts">
                <dt>网格规模</dt><dd>{data.cells.toLocaleString()} 格 · {data.sectors} 扇区</dd>
                <dt>预计结果体积</dt><dd>约 {data.estimatedMb} MB</dd>
                <dt>预计耗时</dt><dd>{match?.state==='SUCCEEDED'?'直接查看，不重新计算':match?'已有任务，剩余耗时未知':
                    checked.value?.referenceSeconds!==undefined?`约 ${checked.value.referenceSeconds} 秒（同网格、同层数的历史用时，含排队）`:'暂无可比历史，无法可靠估时'}</dd>
                {oldTime!==undefined&&<><dt>原任务端到端用时</dt><dd>{oldTime} 秒（含排队）</dd></>}
                <dt>复用检查</dt><dd>{check.value.error?'参数待修正':waiting?'正在检查…':lookup.isError?'检查失败':match?(match.state==='SUCCEEDED'?'已有匹配结果':'已有同参数任务运行中'):'没有匹配记录'}</dd>
            </dl>}
            {check.value.error&&<p class="live-error" role="status">{check.value.error}</p>}
            {!check.value.error&&data?.warning&&<p role="status">{data.warning}</p>}
            {lookup.isError&&<p class="live-error" role="alert">{lookup.error.message} <button type="button" onClick={()=>void lookup.refetch()}>重试</button></p>}
            {action.error&&<p class="live-error" role="alert">{action.error.message}</p>}
            <div class="live-actions">
                <button type="button" class="btn secondary" disabled={waiting||!match||h===undefined} onClick={()=>{if(match&&h!==undefined)props.onOpen(match,h);}}>{match&&match.state!=='SUCCEEDED'?'查看任务进度':'查看已有结果'}</button>
                <button class="btn primary" disabled={waiting||match!==null||!!check.value.error||action.isPending}>{action.isPending?'提交中…':data?.options.heightsM.length===1?'计算此高度':'计算各高度'}</button>
            </div>
        </form>;
    };
},{name:'QuickRadio',props:['project','scene','version','document','onOpen']});
