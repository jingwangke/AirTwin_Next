import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../composables/lifecycle';
import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { useRoute, useRouter } from "vue-router";
import { applySuggestion, cancelSimulation, errorMessage, fetchConsole, saveConfiguration, startSimulation } from '../api/client';
import { keys } from '../api/queries';
import { AsyncState } from '../components/AsyncState';
import { InspectorPanel } from '../components/inspector/InspectorPanel';
import { StatusBar } from '../components/layout/StatusBar';
import { TopBar } from '../components/layout/TopBar';
import { WorkflowBar } from '../components/layout/WorkflowBar';
import { MapPanel } from '../components/map/MapPanel';
import { ModalLayer, Toast } from '../components/modals/Modals';
import { ResultsPanel } from '../components/results/ResultsPanel';
import { Sidebar } from '../components/sidebar/Sidebar';
import { useConsoleStore } from '../store/consoleStore';
import type { ConsoleData } from '../types';
import '../styles.css';
export const SimulationConsolePage = defineComponent((props: {}, { slots }) => {
    const route = useRoute();
    return () => {
        const { projectId = 'wushan', runId = 'R-0248' } = route.params as Record<string, string>;
        // Remount route-scoped mutation observers; an old in-flight response cannot edit a different run.
        return <div class="simulation-console"><ConsoleWorkbench key={`${projectId}/${runId}`} projectId={projectId} runId={runId}/></div>;
    };
}, { name: "SimulationConsolePage", props: [], inheritAttrs: false });
const ConsoleWorkbench = defineComponent((props: {
    projectId: string;
    runId: string;
}, { slots }) => {
    const navigate = useRouter().push;
    const queryClient = useQueryClient();
    const openModal = useConsoleStore((state) => state.openModal);
    const closeModal = useConsoleStore((state) => state.closeModal);
    const showToast = useConsoleStore((state) => state.showToast);
    const queryKey = computed(() => keys.console(props.projectId, props.runId));
    const query = reactive(useQuery(computed(() => ({ queryKey: queryKey.value, queryFn: ({ signal }: {
            signal: AbortSignal;
        }) => fetchConsole(props.projectId, props.runId, signal), retry: false }))));
    const data = computed(() => query.data);
    const goToRun = (id: string) => { closeModal.value(); navigate(`/projects/${encodeURIComponent(props.projectId)}/simulations/${encodeURIComponent(id)}`); };
    const fail = (title: string, error: unknown) => showToast.value({ title, detail: errorMessage(error), tone: 'error' });
    const created = ({ runId: newRunId }: {
        runId: string;
    }) => {
        // Do not seed a new run with the previous run's results or AI suggestions.
        queryClient.removeQueries({ queryKey: keys.console(props.projectId, newRunId), exact: true });
        void queryClient.invalidateQueries({ queryKey: keys.history(props.projectId) });
        void queryClient.invalidateQueries({ queryKey: ['console', props.projectId] });
        goToRun(newRunId);
        showToast.value({ title: `已创建 ${newRunId}`, detail: '正在读取新运行快照；原运行未被覆盖', tone: 'success' });
    };
    const startMutation = reactive(useMutation({
        mutationFn: () => {
            if (!data.value)
                throw new Error('运行配置尚未加载');
            return startSimulation(props.projectId, { source_run_id: props.runId, config: data.value!.config });
        },
        onError: (error) => fail('创建仿真失败', error),
    }));
    const cancelMutation = reactive(useMutation({
        mutationFn: () => cancelSimulation(props.runId),
        onSuccess: (response) => {
            if (response.status)
                queryClient.setQueryData<ConsoleData | null>(queryKey.value, (current) => current ? {
                    ...current, run: { ...current.run, status: response.status! },
                    queue: current.queue.map((item) => item.id === props.runId ? { ...item, status: response.status! } : item),
                } : current);
            void queryClient.invalidateQueries({ queryKey: queryKey.value });
            void queryClient.invalidateQueries({ queryKey: keys.history(props.projectId) });
            void queryClient.invalidateQueries({ queryKey: ['results', props.runId] });
        },
        onError: (error) => fail('取消失败', error),
    }));
    const saveMutation = reactive(useMutation({
        mutationFn: () => {
            if (!data.value)
                throw new Error('配置尚未加载');
            return saveConfiguration(props.projectId, props.runId, data.value.config);
        },
        onSuccess: ({ savedAt }) => {
            queryClient.setQueryData(['saved-config', props.projectId], { config: data.value?.config, savedAt });
            showToast.value({ title: '配置已保存', detail: `保存时间 ${savedAt}`, tone: 'success' });
        },
        onError: (error) => fail('保存失败', error),
    }));
    const aiMutation = reactive(useMutation({
        mutationFn: () => {
            if (!data.value?.ai)
                throw new Error('当前没有可应用的建议');
            return applySuggestion(data.value.ai.id, { project_id: props.projectId, source_run_id: props.runId });
        },
        onError: (error) => fail('应用建议失败', error),
    }));
    const isStarting = computed(() => startMutation.isPending || aiMutation.isPending);
    watchLifecycle(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (!(event.metaKey || event.ctrlKey))
                return;
            if (event.key.toLowerCase() === 'k') {
                event.preventDefault();
                if (data.value)
                    openModal.value('command');
            }
            if (event.key === 'Enter') {
                event.preventDefault();
                if (data.value && !isStarting.value)
                    openModal.value('run');
            }
            if (event.key.toLowerCase() === 's') {
                event.preventDefault();
                if (data.value && !saveMutation.isPending)
                    saveMutation.mutate();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, () => [data.value, isStarting.value, openModal.value, saveMutation]);
    watchLifecycle(() => closeModal.value, () => [closeModal.value]);
    return () => {
        if (!data.value)
            return <div class="page-state"><div class="state-card">
    <AsyncState pending={query.isPending} error={query.error} empty={!query.isPending && !query.error} label={`运行 ${props.runId}`} busy={query.isFetching} retry={() => void query.refetch()}/>
  </div><Toast /></div>;
        return <div class="app-shell">
    <TopBar project={data.value.project} runId={data.value.run.id}/>
    <WorkflowBar runId={data.value.run.id} runStatus={data.value.run.status} isStarting={isStarting.value} savedAt={saveMutation.data?.savedAt} onRun={() => openModal.value('run')} onHistory={() => openModal.value('history')}/>
    <div class="workspace">
      <Sidebar data={data.value} onOpenRun={goToRun}/>
      <main class="center">
        <MapPanel data={data.value}/>
        <ResultsPanel data={data.value} runStatus={data.value.run.status} progress={data.value.run.progress} isCanceling={cancelMutation.isPending} onCancel={() => openModal.value('cancel')} onOpenCompare={() => openModal.value('compare')} onOpenEvidence={() => openModal.value('evidence')} onOpenAi={() => openModal.value('ai')}/>
      </main>
      <InspectorPanel data={data.value} isSaving={saveMutation.isPending} isStarting={isStarting.value} onSave={() => {
                if (!saveMutation.isPending)
                    saveMutation.mutate();
            }} onRun={() => openModal.value('run')} onOpenAi={() => openModal.value('ai')} onOpenEvidence={() => openModal.value('evidence')}/>
    </div>
    <StatusBar run={data.value.run} savedAt={saveMutation.data?.savedAt}/>
    <ModalLayer data={data.value} runStatus={data.value.run.status} isStarting={isStarting.value} isCanceling={cancelMutation.isPending} onOpenRun={goToRun} onConfirmRun={() => {
                if (!isStarting.value)
                    startMutation.mutate(undefined, { onSuccess: created });
            }} onConfirmCancel={() => {
                if (!cancelMutation.isPending && data.value && ['queued', 'running'].includes(data.value.run.status))
                    cancelMutation.mutate(undefined, { onSuccess: (response) => { closeModal.value(); showToast.value({ title: response.status === 'canceled' ? '运行已取消' : '取消请求已提交', detail: '最终状态以服务端快照为准', tone: 'info' }); } });
            }} onConfirmAi={() => {
                if (!isStarting.value)
                    aiMutation.mutate(undefined, { onSuccess: created });
            }}/>
    <Toast />
    <span class="sr-only" aria-live="polite">{query.isFetching ? '正在刷新数据' : ''}</span>
  </div>;
    };
}, { name: "ConsoleWorkbench", props: ["projectId", "runId"], inheritAttrs: false });
