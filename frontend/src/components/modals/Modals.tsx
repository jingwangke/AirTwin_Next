import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../../composables/lifecycle';
import { ArrowUpRight, Check, Clock, GitCompare, History, Play, Search, Sparkles, Square, X, } from "lucide-vue-next";
import { useInfiniteQuery, useQuery } from "@tanstack/vue-query";
import { fetchComparison, fetchRunHistory } from '../../api/client';
import { keys, useEvidence } from '../../api/queries';
import { AsyncState } from '../AsyncState';
import { modalTrigger, useConsoleStore } from '../../store/consoleStore';
import type { ConsoleData, RunStatus } from '../../types';
interface ModalProps {
    title: string;
    subtitle?: string;
    children?: VNodeChild;
    footer?: VNodeChild;
    onClose: () => void;
    width?: 'sm' | 'md' | 'lg';
}
function trapFocus(event: KeyboardEvent, dialog: HTMLElement | null) {
    if (event.key !== 'Tab' || !dialog)
        return;
    const elements = Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input, textarea, select, a[href], [tabindex="0"]'));
    const first = elements[0], last = elements.at(-1);
    if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
    }
    if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
    }
}
const ComparisonModal = defineComponent((props: {
    data: ConsoleData;
    onClose: () => void;
}, { slots }) => {
    const baseline = computed(() => props.data.comparison.baseline);
    const query = reactive(useQuery(computed(() => ({ queryKey: keys.result(props.data.run.id, `compare:${baseline.value}`), queryFn: ({ signal }: {
            signal: AbortSignal;
        }) => fetchComparison(props.data.run.id, baseline.value, signal), enabled: Boolean(baseline.value), staleTime: Infinity, retry: false }))));
    return () => {
        return <Modal title="运行对比" subtitle={baseline.value ? `${baseline.value} → ${props.data.run.id}` : '当前运行未指定对比基线'} width="lg" onClose={props.onClose}>
    <AsyncState pending={Boolean(baseline.value) && query.isPending} error={query.error} empty={!baseline.value || !query.data?.rows.length} label="对比结果" retry={baseline.value ? () => void query.refetch() : undefined} busy={query.isFetching}/>
    {query.isSuccess && query.data.rows.length > 0 && <table class="data-table modal-table">
      <thead><tr><th>指标</th><th>{query.data.baseline}</th><th>{query.data.current}</th><th>变化</th></tr></thead>
      <tbody>{query.data.rows.map((row) => <tr key={row.label}><td>{row.label}</td><td class="num-cell">{row.baseline}</td><td class="num-cell">{row.current}</td><td class={`delta ${row.tone}`}>{row.delta}</td></tr>)}</tbody>
    </table>}
  </Modal>;
    };
}, { name: "ComparisonModal", props: ["data", "onClose"], inheritAttrs: false });
const EvidenceModal = defineComponent((props: {
    data: ConsoleData;
    onClose: () => void;
    onApply: () => void;
}, { slots }) => {
    const query = useEvidence(props.data.ai?.id, true);
    return () => {
        return <Modal title="AI 建议依据" subtitle={props.data.ai?.basis} onClose={props.onClose} footer={<>
    <button type="button" class="btn secondary" onClick={props.onClose}>关闭</button>
    <button type="button" class="btn primary" disabled={!props.data.ai || !query.isSuccess || !query.data.length} onClick={props.onApply}>应用建议</button>
  </>}>
    <AsyncState pending={Boolean(props.data.ai) && query.isPending} error={query.error} empty={!props.data.ai || !query.data?.length} label="建议依据" retry={props.data.ai ? () => void query.refetch() : undefined} busy={query.isFetching}/>
    {query.isSuccess && <ul class="modal-evidence-list">{query.data.map((item, index) => <li key={index}><Check size={11}/>{item}</li>)}</ul>}
  </Modal>;
    };
}, { name: "EvidenceModal", props: ["data", "onClose", "onApply"], inheritAttrs: false });
const Modal = defineComponent((props: ModalProps, { slots }) => {
    const dialogRef = shallowRef<HTMLElement | null>(null);
    watchLifecycle(() => {
        dialogRef.value?.querySelector<HTMLButtonElement>('button')?.focus();
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape')
                props.onClose();
            trapFocus(event, dialogRef.value);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, () => [props.onClose]);
    return () => {
        return (<div class="modal-backdrop" role="presentation" onMousedown={(event: any) => {
                if (event.target === event.currentTarget)
                    props.onClose();
            }}>
      <section ref={dialogRef} class={`modal modal-${(props.width ?? 'md')}`} role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <header class="modal-head">
          <div>
            <h2 id="modal-title">{props.title}</h2>
            {props.subtitle && <p>{props.subtitle}</p>}
          </div>
          <button type="button" class="icon-button" aria-label="关闭弹窗" onClick={props.onClose}><X size={15}/></button>
        </header>
        <div class="modal-body">{slots.default?.()}</div>
        {props.footer && <footer class="modal-foot">{props.footer}</footer>}
      </section>
    </div>);
    };
}, { name: "Modal", props: ["title", "subtitle", "footer", "onClose", "width"], inheritAttrs: false });
interface ModalLayerProps {
    data: ConsoleData;
    runStatus: RunStatus;
    isStarting: boolean;
    isCanceling: boolean;
    onOpenRun: (id: string) => void;
    onConfirmRun: () => void;
    onConfirmCancel: () => void;
    onConfirmAi: () => void;
}
export const ModalLayer = defineComponent((props: ModalLayerProps, { slots }) => {
    const modal = useConsoleStore((state) => state.modal);
    const closeModal = useConsoleStore((state) => state.closeModal);
    const openModal = useConsoleStore((state) => state.openModal);
    const showToast = useConsoleStore((state) => state.showToast);
    const triggerRef = shallowRef<(HTMLElement | null) | null>(null);
    const isOpen = computed(() => modal.value !== null);
    watchLifecycle(() => {
        if (!isOpen.value)
            return;
        // Layout effects inside Modal may focus before this effect: opener is captured by the store.
        triggerRef.value = modalTrigger;
        return () => {
            if (triggerRef.value?.isConnected)
                triggerRef.value.focus();
        };
    }, () => [isOpen.value]);
    return () => {
        if (modal.value === 'run') {
            return (<Modal title="运行新仿真" subtitle={`参数将冻结为新的场景快照，当前 ${props.data.run.id} 不受影响。`} onClose={closeModal.value} footer={<>
            <button type="button" class="btn secondary" onClick={closeModal.value}>取消</button>
            <button type="button" class="btn primary" onClick={props.onConfirmRun} disabled={props.isStarting}>
              <Play size={12}/>{props.isStarting ? '正在创建…' : '确认运行'}
            </button>
          </>}>
        <div class="run-summary-grid">
          <div><span>场景</span><b>{props.data.config.scene} {props.data.config.sceneVersion}</b></div>
          <div><span>频段</span><b>{props.data.config.band} / {props.data.config.bandwidth}</b></div>
          <div><span>传播模型</span><b>{props.data.config.model}</b></div>
          <div><span>栅格</span><b>{props.data.config.grid}</b></div>
          <div><span>参与基站</span><b>{props.data.config.bsEnabled} / {props.data.config.bsTotal}</b></div>
          <div><span>任务</span><b>{props.data.config.mission}</b></div>
        </div>
        <div class="modal-note"><Clock size={12}/>提交后由服务端分配运行 ID，耗时与资源以实际调度为准。</div>
      </Modal>);
        }
        if (modal.value === 'cancel') {
            return (<Modal title="取消当前运行？" subtitle={`${props.data.run.id} 已完成 ${props.data.run.progress}% 的 SINR 计算。`} onClose={closeModal.value} width="sm" footer={<>
            <button type="button" class="btn secondary" onClick={closeModal.value}>继续运行</button>
            <button type="button" class="btn danger" onClick={props.onConfirmCancel} disabled={props.isCanceling || !['queued', 'running'].includes(props.runStatus)}><Square size={11}/>{props.isCanceling ? '正在取消…' : '取消运行'}</button>
          </>}>
        <p class="modal-copy">提交取消请求后，任务终止状态与部分产物的保留情况以服务端结果为准。</p>
      </Modal>);
        }
        if (modal.value === 'history') {
            return <HistoryModal projectId={props.data.project.id} onClose={closeModal.value} onOpen={props.onOpenRun}/>;
        }
        if (modal.value === 'compare') {
            return <ComparisonModal data={props.data} onClose={closeModal.value}/>;
        }
        if (modal.value === 'ai') {
            if (!props.data.ai)
                return <Modal title="AI 建议" onClose={closeModal.value}><AsyncState empty label="AI 建议"/></Modal>;
            return (<Modal title="应用 AI 建议并重跑" subtitle="将创建一个新的仿真快照，不会覆盖当前运行。" onClose={closeModal.value} footer={<>
            <button type="button" class="btn secondary" onClick={closeModal.value}>取消</button>
            <button type="button" class="btn primary" onClick={props.onConfirmAi} disabled={props.isStarting}>
              <Play size={12}/>{props.isStarting ? '正在创建…' : '应用并重跑'}
            </button>
          </>}>
        <div class="ai-modal-card">
          <div class="ai-modal-title"><Sparkles size={14}/>{props.data.ai.title}</div>
          <p>{props.data.ai.summary}</p>
          <div class="ai-modal-values"><span>{props.data.ai.currentValue}</span><ArrowUpRight size={13}/><b>{props.data.ai.proposedValue}</b></div>
          <div class="ai-impact-row"><span>预计影响</span><b>{props.data.ai.impact}</b></div>
        </div>
        <div class="modal-note"><Clock size={12}/>仅向服务端提交此建议；不会修改当前运行，最终效果以重跑结果为准。</div>
      </Modal>);
        }
        if (modal.value === 'evidence') {
            return <EvidenceModal data={props.data} onClose={closeModal.value} onApply={() => openModal.value('ai')}/>;
        }
        if (modal.value === 'command') {
            return <CommandPalette onClose={closeModal.value} onRun={() => openModal.value('run')} onHistory={() => openModal.value('history')} onCompare={() => openModal.value('compare')} onAi={() => openModal.value('ai')} onEvidence={() => openModal.value('evidence')}/>;
        }
        return null;
    };
}, { name: "ModalLayer", props: ["data", "runStatus", "isStarting", "isCanceling", "onOpenRun", "onConfirmRun", "onConfirmCancel", "onConfirmAi"], inheritAttrs: false });
const HistoryModal = defineComponent((props: {
    projectId: string;
    onClose: () => void;
    onOpen: (id: string) => void;
}, { slots }) => {
    const query = reactive(useInfiniteQuery(computed(() => ({ queryKey: keys.history(props.projectId), initialPageParam: null as string | null,
        queryFn: ({ pageParam, signal }: {
            pageParam: string | null;
            signal: AbortSignal;
        }) => fetchRunHistory(props.projectId, pageParam, signal), getNextPageParam: (page: Awaited<ReturnType<typeof fetchRunHistory>>) => page.next_cursor ?? undefined, staleTime: 60000, retry: false }))));
    const runHistory = computed(() => query.data?.pages.flatMap((page) => page.items) ?? []);
    const filter = shallowRef<'all' | 'running' | 'succeeded' | 'failed'>('all'), setFilter = (next: typeof filter.value | ((previous: typeof filter.value) => typeof filter.value)) => { filter.value = typeof next === "function" ? (next as (previous: typeof filter.value) => typeof filter.value)(filter.value) : next; };
    const filtered = computed(() => runHistory.value.filter((run) => {
        if (filter.value === 'all')
            return true;
        if (filter.value === 'failed')
            return run.status === 'failed' || run.status === 'canceled';
        return run.status === filter.value || filter.value === 'running' && run.status === 'queued';
    }));
    return () => {
        return (<Modal title="运行历史" subtitle={`已加载 ${runHistory.value.length} 条运行，筛选作用于已加载记录`} width="lg" onClose={props.onClose}>
      <div class="history-filters">
        {[
                ['all', '全部'],
                ['running', '进行中'],
                ['succeeded', '已完成'],
                ['failed', '失败 / 取消'],
            ].map(([key, label]) => (<button key={key} type="button" class={`filter-chip ${filter.value === key ? 'on' : ''}`} onClick={() => setFilter(key as typeof filter.value)}>{label}</button>))}
      </div>
      <AsyncState pending={query.isPending} error={!query.data ? query.error : null} empty={!query.isPending && !filtered.value.length} label="运行记录" retry={() => void query.refetch()} busy={query.isFetching}/>
      {filtered.value.length > 0 && <table class="data-table modal-table">
        <thead><tr><th>运行</th><th>场景</th><th>模型</th><th>功率</th><th>开始</th><th>耗时</th><th>覆盖率</th><th>状态</th><th /></tr></thead>
        <tbody>
          {filtered.value.map((run) => (<tr key={run.id}>
              <td class="num-cell">{run.id}</td>
              <td>{run.scenario}</td>
              <td>{run.model}</td>
              <td class="num-cell">{run.power}</td>
              <td class="num-cell">{run.started}</td>
              <td class="num-cell">{run.duration}</td>
              <td class="num-cell">{run.coverage}</td>
              <td><span class={`badge ${run.status === 'succeeded' ? 'ok' : ['running', 'queued'].includes(run.status) ? 'watch' : 'bad'}`}>{run.status === 'queued' ? '排队中' : run.status === 'succeeded' ? '已完成' : run.status === 'running' ? '运行中' : run.status === 'failed' ? '失败' : '已取消'}</span></td>
              <td><button type="button" class="table-link" onClick={() => props.onOpen(run.id)}>打开</button></td>
            </tr>))}
        </tbody>
      </table>}
      {query.data && query.isError && <AsyncState error={query.error} label="运行历史刷新" retry={() => void query.refetch()} busy={query.isFetching}/>}
      {query.hasNextPage && <button type="button" class="inline-action" disabled={query.isFetching} onClick={() => void query.fetchNextPage()}>{query.isFetching ? '加载中…' : '加载更多'}</button>}
      <div class="modal-note"><History size={12}/>历史运行保留输入快照与配置哈希，可复现、可对比。</div>
    </Modal>);
    };
}, { name: "HistoryModal", props: ["projectId", "onClose", "onOpen"], inheritAttrs: false });
const CommandPalette = defineComponent((props: {
    onClose: () => void;
    onRun: () => void;
    onHistory: () => void;
    onCompare: () => void;
    onAi: () => void;
    onEvidence: () => void;
}, { slots }) => {
    const query = shallowRef(''), setQuery = (next: typeof query.value | ((previous: typeof query.value) => typeof query.value)) => { query.value = typeof next === "function" ? (next as (previous: typeof query.value) => typeof query.value)(query.value) : next; };
    const inputRef = shallowRef<HTMLInputElement | null>(null);
    const dialogRef = shallowRef<HTMLElement | null>(null);
    watchLifecycle(() => {
        inputRef.value?.focus();
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape')
                props.onClose();
            trapFocus(event, dialogRef.value);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, () => [props.onClose]);
    const actions = computed(() => [
        { id: 'run', label: '运行仿真', hint: '创建新的场景快照并运行', icon: Play, run: props.onRun },
        { id: 'history', label: '打开运行历史', hint: '查看当前项目的运行记录', icon: History, run: props.onHistory },
        { id: 'compare', label: '对比当前运行与基线', hint: '查看覆盖率与链路指标变化', icon: GitCompare, run: props.onCompare },
        { id: 'ai', label: '应用 AI 建议并重跑', hint: '检查当前建议的变更与预计影响', icon: Sparkles, run: props.onAi },
        { id: 'evidence', label: '查看 AI 建议依据', hint: '当前弱覆盖区分析', icon: ArrowUpRight, run: props.onEvidence },
    ]);
    const filtered = computed(() => actions.value.filter((action) => `${action.label}${action.hint}`.toLowerCase().includes(query.value.toLowerCase())));
    return () => {
        return (<div class="modal-backdrop" role="presentation" onMousedown={(event: any) => {
                if (event.target === event.currentTarget)
                    props.onClose();
            }}>
      <section ref={dialogRef} class="command-palette" role="dialog" aria-modal="true" aria-label="命令面板">
        <div class="command-search">
          <Search size={16}/>
          <input ref={inputRef} value={query.value} onInput={(event: any) => setQuery(event.target.value)} placeholder="搜索运行、对象或命令…" onKeydown={(event: any) => {
                if (event.key === 'Enter' && filtered.value[0]) {
                    props.onClose();
                    filtered.value[0].run();
                }
                if (event.key === 'Escape')
                    props.onClose();
            }}/>
          <button type="button" class="icon-button" aria-label="关闭命令面板" onClick={props.onClose}><X size={14}/></button>
        </div>
        <div class="command-list">
          {filtered.value.length === 0 && <div class="command-empty">没有匹配的命令</div>}
          {filtered.value.map((action) => (<button key={action.id} type="button" class="command-item" onClick={() => { props.onClose(); action.run(); }}>
              <span class="command-icon"><action.icon size={14}/></span>
              <span><b>{action.label}</b><small>{action.hint}</small></span>
              <span class="command-enter">↵</span>
            </button>))}
        </div>
        <div class="command-foot">Tab 导航 · ↵ 执行 · ESC 关闭</div>
      </section>
    </div>);
    };
}, { name: "CommandPalette", props: ["onClose", "onRun", "onHistory", "onCompare", "onAi", "onEvidence"], inheritAttrs: false });
export const Toast = defineComponent((props: {}, { slots }) => {
    const toast = useConsoleStore((state) => state.toast);
    const clearToast = useConsoleStore((state) => state.clearToast);
    watchLifecycle(() => {
        if (!toast.value)
            return;
        const timer = window.setTimeout(clearToast.value, 3200);
        return () => window.clearTimeout(timer);
    }, () => [clearToast.value, toast.value]);
    return () => {
        if (!toast.value)
            return null;
        return (<div class={`toast toast-${toast.value.tone}`} role="status">
      <span class="toast-mark">{toast.value.tone === 'success' ? <Check size={12}/> : toast.value.tone === 'warning' ? <Clock size={12}/> : <Sparkles size={12}/>}</span>
      <span><b>{toast.value.title}</b>{toast.value.detail && <small>{toast.value.detail}</small>}</span>
      <button type="button" aria-label="关闭提示" onClick={clearToast.value}><X size={11}/></button>
    </div>);
    };
}, { name: "Toast", props: [], inheritAttrs: false });
