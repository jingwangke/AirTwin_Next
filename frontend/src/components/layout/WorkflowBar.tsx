import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../../composables/lifecycle';
import { Check, ChevronDown, ChevronRight, Clock, History, Play } from "lucide-vue-next";
import type { RunStatus } from '../../types';
interface WorkflowBarProps {
    runId: string;
    runStatus: RunStatus;
    isStarting: boolean;
    savedAt?: string;
    onRun: () => void;
    onHistory: () => void;
}
const STEPS = [
    { key: 'scene', label: '场景' },
    { key: 'base', label: '基站' },
    { key: 'mission', label: '任务' },
    { key: 'simulation', label: '仿真' },
    { key: 'results', label: '结果' },
];
const STATUS_LABEL: Record<RunStatus, string> = {
    queued: '排队中',
    running: '运行中',
    succeeded: '已完成',
    failed: '失败',
    canceled: '已取消',
};
export const WorkflowBar = defineComponent((props: WorkflowBarProps, { slots }) => {
    return () => {
        return (<nav class="workflow" aria-label="仿真流程">
      <ol class="steps">
        {STEPS.map((step, index) => {
                const done = index < 3;
                const active = index === 3;
                return (<li key={step.key} class="step-wrap">
              <div class={`step ${done ? 'done' : ''} ${active ? 'on' : ''} ${index === 4 ? 'disabled' : ''}`} aria-current={active ? 'step' : undefined} title={done ? '已完成' : active ? '当前步骤' : '运行完成后解锁'}>
                <span class="step-number">
                  {done ? <Check size={8}/> : index + 1}
                </span>
                {step.label}
              </div>
              {index < STEPS.length - 1 && <ChevronRight class="step-sep" size={11} aria-hidden/>}
            </li>);
            })}
      </ol>
      <div class="workflow-spacer"/>
      <button type="button" class="run-select" onClick={props.onHistory}>
        <span>运行 <b>{props.runId}</b></span>
        <span class={`run-state ${props.runStatus}`}>{STATUS_LABEL[props.runStatus]}</span>
        <ChevronDown size={10}/>
      </button>
      <button type="button" class="wf-link" onClick={props.onHistory}><History size={11}/>历史运行</button>
      <span class="autosave"><Clock size={10}/>{props.savedAt ? `已保存 ${props.savedAt}` : '未在本页保存'}</span>
      <button type="button" class="btn-run-top" onClick={props.onRun} disabled={props.isStarting}>
        <Play size={11}/>
        {props.isStarting ? '创建中…' : '运行仿真'}
      </button>
    </nav>);
    };
}, { name: "WorkflowBar", props: ["runId", "runStatus", "isStarting", "savedAt", "onRun", "onHistory"], inheritAttrs: false });
