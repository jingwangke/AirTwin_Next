import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../composables/lifecycle';
import { useMutation, useQuery } from "@tanstack/vue-query";
import { spring, pid, type Job, type Page } from '../api/spring';
import type { SceneDocument } from '../api/buildingGeometry';
export const TaskSetup = defineComponent((props: {
    project: string;
    scene: string;
    version: number;
    document: SceneDocument;
    kind: string;
    onSubmitted: (job: Job) => void;
}, { slots }) => {
    const root = computed(() => pid(props.project));
    const radio = shallowRef(''), setRadio = (next: typeof radio.value | ((previous: typeof radio.value) => typeof radio.value)) => { radio.value = typeof next === "function" ? (next as (previous: typeof radio.value) => typeof radio.value)(radio.value) : next; }, height = shallowRef(''), setHeight = (next: typeof height.value | ((previous: typeof height.value) => typeof height.value)) => { height.value = typeof next === "function" ? (next as (previous: typeof height.value) => typeof height.value)(height.value) : next; }, speed = shallowRef('10'), setSpeed = (next: typeof speed.value | ((previous: typeof speed.value) => typeof speed.value)) => { speed.value = typeof next === "function" ? (next as (previous: typeof speed.value) => typeof speed.value)(speed.value) : next; }, step = shallowRef('25'), setStep = (next: typeof step.value | ((previous: typeof step.value) => typeof step.value)) => { step.value = typeof next === "function" ? (next as (previous: typeof step.value) => typeof step.value)(step.value) : next; };
    const margin = shallowRef('2'), setMargin = (next: typeof margin.value | ((previous: typeof margin.value) => typeof margin.value)) => { margin.value = typeof next === "function" ? (next as (previous: typeof margin.value) => typeof margin.value)(margin.value) : next; }, horizontal = shallowRef('5'), setHorizontal = (next: typeof horizontal.value | ((previous: typeof horizontal.value) => typeof horizontal.value)) => { horizontal.value = typeof next === "function" ? (next as (previous: typeof horizontal.value) => typeof horizontal.value)(horizontal.value) : next; }, vertical = shallowRef('3'), setVertical = (next: typeof vertical.value | ((previous: typeof vertical.value) => typeof vertical.value)) => { vertical.value = typeof next === "function" ? (next as (previous: typeof vertical.value) => typeof vertical.value)(vertical.value) : next; }, sinr = shallowRef('-8'), setSinr = (next: typeof sinr.value | ((previous: typeof sinr.value) => typeof sinr.value)) => { sinr.value = typeof next === "function" ? (next as (previous: typeof sinr.value) => typeof sinr.value)(sinr.value) : next; }, duration = shallowRef('300'), setDuration = (next: typeof duration.value | ((previous: typeof duration.value) => typeof duration.value)) => { duration.value = typeof next === "function" ? (next as (previous: typeof duration.value) => typeof duration.value)(duration.value) : next; };
    const tasks = shallowRef([{ start: ['', '', ''], goal: ['', '', ''] }]), setTasks = (next: typeof tasks.value | ((previous: typeof tasks.value) => typeof tasks.value)) => { tasks.value = typeof next === "function" ? (next as (previous: typeof tasks.value) => typeof tasks.value)(tasks.value) : next; };
    const sources = reactive(useQuery(computed(() => ({ queryKey: ['fleet-sources', props.project, props.scene, props.version], enabled: props.kind === 'FLEET_PLAN', retry: false, queryFn: async () => {
            const found: Array<{
                id: string;
                label: string;
                heights: number[];
            }> = [];
            for (let page = 1;; page++) {
                const list = await spring<Page<Job>>(`${root.value}/jobs?kind=RADIO_MAP&state=SUCCEEDED&page=${page}&size=100`);
                for (const job of list.rows.filter(j => j.scene_id === props.scene && j.scene_version === props.version)) {
                    const input = await spring<{
                        options: {
                            heightsM: number[];
                            gridResolutionM?: number;
                        };
                    }>(`${root.value}/jobs/${job.id}/input`);
                    found.push({ id: job.id, heights: input.options.heightsM, label: `${input.options.heightsM.join('/')} 米 · 网格 ${input.options.gridResolutionM ?? 10} 米 · ${job.id.slice(0, 8)}` });
                }
                if (page * 100 >= list.total)
                    break;
            }
            return found;
        } }))));
    const source = computed(() => sources.data?.find(s => s.id === radio.value));
    const number = (s: string, name: string, min: number, max: number) => {
        const n = Number(s);
        if (!s.trim() || !Number.isFinite(n) || n < min || n > max)
            throw new Error(`${name}需在 ${min}–${max} 范围内`);
        return n;
    };
    const submit = reactive(useMutation({ mutationFn: async () => {
            let options: Record<string, unknown> = {};
            if (props.kind === 'FLEET_PLAN') {
                if (!source.value)
                    throw new Error('请选择当前区域版本的无线覆盖结果；没有结果时请先计算无线覆盖。');
                const h = number(height.value, '飞行高度', .1, props.document.bounds.maxAltitudeM);
                if (!source.value.heights.includes(h))
                    throw new Error('该高度不在所选无线图中，请先补算。');
                const g = number(step.value, '规划网格', 2, 100);
                if ((Math.floor(props.document.bounds.widthM / g) + 1) * (Math.floor(props.document.bounds.lengthM / g) + 1) > 100000)
                    throw new Error('规划网格超过10万个节点，请增大间距。');
                options = { radioJobId: radio.value, altitudeLayersM: [h], gridResolutionM: g, speedMps: number(speed.value, '速度', .1, 100), safetyMarginM: number(margin.value, '避障距离', 0, 100), horizontalSeparationM: number(horizontal.value, '水平间距', .1, 100), verticalSeparationM: number(vertical.value, '垂直间距', .1, 100), minSinrDb: number(sinr.value, '最低SINR', -50, 100), maxDurationSeconds: number(duration.value, '最大航程时间', 1, 600), timeStepSeconds: 1, tasks: tasks.value.map((t, i) => ({ uavId: `UAV${i + 1}`, start: t.start.map((v, j) => number(v, `UAV${i + 1} 起点 ${'XYZ'[j]}`, 0, [props.document.bounds.widthM, props.document.bounds.lengthM, props.document.bounds.maxAltitudeM][j])), goal: t.goal.map((v, j) => number(v, `UAV${i + 1} 终点 ${'XYZ'[j]}`, 0, [props.document.bounds.widthM, props.document.bounds.lengthM, props.document.bounds.maxAltitudeM][j])) })) };
                if (!Number.isInteger(options.maxDurationSeconds))
                    throw new Error('最大航程时间请输入整数秒');
            }
            return spring<Job>(`${root.value}/jobs`, { method: 'POST', body: JSON.stringify({ sceneId: props.scene, sceneVersion: props.version, kind: props.kind, options, requestKey: crypto.randomUUID() }) });
        }, onSuccess: props.onSubmitted }));
    const field = (label: string, value: string, set: (s: string) => void) => <label>{label}<input type="number" step="any" required value={value} onInput={(e: any) => set(e.target.value)}/></label>;
    return () => {
        return <form class="task-setup" onSubmit={(e: any) => {
                e.preventDefault();
                if (!submit.isPending)
                    submit.mutate();
            }}>{props.kind === 'VALIDATE_SCENE' ? <p>校验当前区域 v{props.version} 的建筑解析与数据警告，无需填写计算参数。不是飞行安全认证。</p> : <><label>无线覆盖结果<select required value={radio.value} onChange={(e: any) => { setRadio(e.target.value); setHeight(String(sources.data?.find(s => s.id === e.target.value)?.heights[0] ?? '')); }}><option value="">选择当前区域的结果</option>{sources.data?.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>{sources.isPending && <p>读取可用无线图…</p>}{sources.error && <p role="alert">读取失败 <button type="button" onClick={() => void sources.refetch()}>重试</button></p>}{sources.data?.length === 0 && <p>没有可用无线图，请先切换到无线覆盖分析计算所需高度。</p>}<div class="task-fields"><label>飞行高度（米）<select required value={height.value} onChange={(e: any) => setHeight(e.target.value)}><option value="">选择高度</option>{source.value?.heights.map(h => <option key={h} value={h}>{h}</option>)}</select></label>{field('速度 m/s', speed.value, setSpeed)}{field('规划网格 m', step.value, setStep)}</div><p>坐标使用区域局部坐标：X 向东、Y 向北、Z 为高度，单位米。当前使用单一巡航高度层。</p>{tasks.value.map((t, i) => <fieldset key={i}><legend>UAV{i + 1}</legend>{(['start', 'goal'] as const).map(k => <label key={k}>{k === 'start' ? '起点' : '终点'} X / Y / Z<div class="task-fields">{t[k].map((v, j) => <input key={j} type="number" step="any" required aria-label={`UAV${i + 1} ${k} ${'XYZ'[j]}`} value={v} onInput={(e: any) => setTasks(tasks.value.map((row, n) => n === i ? { ...row, [k]: row[k].map((x, a) => a === j ? e.target.value : x) } : row))}/>)}</div></label>)}{tasks.value.length > 1 && <button type="button" onClick={() => setTasks(tasks.value.filter((_, n) => n !== i))}>移除</button>}</fieldset>)}<button type="button" disabled={tasks.value.length >= 8} onClick={() => setTasks([...tasks.value, { start: ['', '', ''], goal: ['', '', ''] }])}>＋ 添加无人机（最多8架）</button><details><summary>安全与通信约束</summary><div class="task-fields">{field('建筑避障距离 m', margin.value, setMargin)}{field('水平机间距 m', horizontal.value, setHorizontal)}{field('垂直机间距 m', vertical.value, setVertical)}{field('最低 SINR dB', sinr.value, setSinr)}{field('最大航程时间 s', duration.value, setDuration)}</div></details></>}{submit.error && <p role="alert" class="live-error">{submit.error.message}</p>}<button class="btn primary" disabled={submit.isPending || (props.kind === 'FLEET_PLAN' && !source.value)}>{submit.isPending ? '提交中…' : props.kind === 'VALIDATE_SCENE' ? '开始校验' : '生成航线'}</button></form>;
    };
}, { name: "TaskSetup", props: ["project", "scene", "version", "document", "kind", "onSubmitted"], inheritAttrs: false });
