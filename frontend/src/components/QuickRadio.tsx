import { confirmDialog } from './AppDialog';
import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../composables/lifecycle';
import { useMutation, useQuery } from "@tanstack/vue-query";
import { spring, pid, type Job, type Page } from '../api/spring';
import { radioPreflight, type RadioScene } from '../api/radioPreflight';
import { sameRadioOptions } from '../api/radioReuse';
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
    project: string;
    scene: string;
    version: number;
    document: RadioScene;
    grid: string;
    power: boolean;
    onGridChange: (value: string) => void;
    onOpen: (job: Job, height: number) => void;
}, { slots }) => {
    const height = shallowRef('1.5'), setHeight = (next: typeof height.value | ((previous: typeof height.value) => typeof height.value)) => { height.value = typeof next === "function" ? (next as (previous: typeof height.value) => typeof height.value)(height.value) : next; }, unused1044 = shallowRef(''), setNotice = (next: typeof unused1044.value | ((previous: typeof unused1044.value) => typeof unused1044.value)) => { unused1044.value = typeof next === "function" ? (next as (previous: typeof unused1044.value) => typeof unused1044.value)(unused1044.value) : next; };
    const action = reactive(useMutation({ mutationFn: async () => {
            const check = radioPreflight(props.document, height.value, props.grid, props.power);
            if (check.options.heightsM.length !== 1)
                throw new Error('快捷查看每次输入一个高度；多个高度请使用下方批量计算。');
            if (check.error)
                throw new Error(check.error);
            const h = check.options.heightsM[0], root = pid(props.project);
            setNotice('正在查找同区域版本、同计算参数的记录…');
            // Search every page; a failed lookup must never silently create duplicate work.
            for (let page = 1;; page++) {
                const list = await spring<Page<Job>>(`${root}/jobs?kind=RADIO_MAP&page=${page}&size=100`);
                for (const job of list.rows) {
                    if (job.scene_id !== props.scene || job.scene_version !== props.version || !['SUCCEEDED', 'QUEUED', 'RUNNING'].includes(job.state))
                        continue;
                    const input = await spring<{
                        options: Record<string, unknown>;
                    }>(`${root}/jobs/${job.id}/input`);
                    if (!sameRadioOptions(input.options, h, Number(props.grid), props.power))
                        continue;
                    // Only reuse results from the supported engine, not arbitrary imported results.
                    if (job.state === 'SUCCEEDED') {
                        const completed = await spring<Job>(`${root}/jobs/${job.id}/result`);
                        const result = completed.result as {
                            engine?: string;
                            layers?: {
                                heightM: number;
                            }[];
                        } | undefined;
                        if (result?.engine !== 'sionna-rt-2.0.1-cpu' || !result.layers?.some(l => l.heightM === h))
                            continue;
                    }
                    return { job, h, reused: true };
                }
                if (page * 100 >= list.total)
                    break;
            }
            if (check.warning && !await confirmDialog(`${h} 米尚未计算。预计结果约 ${check.estimatedMb} MB，是否只补算此高度？`))
                return null;
            setNotice(`正在提交 ${h} 米计算，不会重算其他高度…`);
            const job = await spring<Job>(`${root}/jobs`, { method: 'POST', body: JSON.stringify({ sceneId: props.scene, sceneVersion: props.version, kind: 'RADIO_MAP', requestKey: crypto.randomUUID(), options: check.options }) });
            return { job, h, reused: false };
        }, onSuccess: value => {
            if (!value) {
                setNotice('已取消提交');
                return;
            }
            setNotice(value.reused ? value.job.state === 'SUCCEEDED' ? '已打开已有结果，没有重复计算。' : '该高度正在计算，已打开任务进度。' : `已提交 ${value.h} 米计算，完成后自动显示。`);
            props.onOpen(value.job, value.h);
        }, onError: () => setNotice('') }));
    return () => {
        return <section class="quick-radio inline-radio"><div class="inline-radio-fields"><label>高度<input aria-label="查看高度（米）" type="number" min="0.1" max={props.document.bounds.maxAltitudeM} step="any" value={height.value} disabled={action.isPending} onInput={(e: any) => { setHeight(e.target.value); setNotice(''); action.reset(); }}/>米</label><label>网格<input aria-label="网格间距（米）" type="number" min="1" max="1000" step="any" value={props.grid} disabled={action.isPending} onInput={(e: any) => { props.onGridChange(e.target.value); setNotice(''); action.reset(); }}/>米</label><button type="button" class="btn primary" disabled={action.isPending} onClick={async () => action.mutate()}>{action.isPending ? '处理中…' : '应用'}</button></div>{action.error && <p role="alert" class="live-error">{action.error.message}</p>}</section>;
    };
}, { name: "QuickRadio", props: ["project", "scene", "version", "document", "grid", "power", "onGridChange", "onOpen"], inheritAttrs: false });
