import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../composables/lifecycle';
import { AlertTriangle, Inbox, Loader2, RefreshCw } from "lucide-vue-next";
import { errorMessage } from '../api/client';
interface Props {
    pending?: boolean;
    error?: unknown;
    empty?: boolean;
    label?: string;
    retry?: () => void;
    busy?: boolean;
}
export const AsyncState = defineComponent((props: Props, { slots }) => {
    return () => {
        if (!props.pending && !props.error && !props.empty)
            return null;
        return <div class="async-state" role={props.error ? 'alert' : 'status'} aria-live="polite">
    {props.pending ? <Loader2 size={18} class="spin"/> : props.error ? <AlertTriangle size={18}/> : <Inbox size={18}/>}
    <b>{props.pending ? `正在加载${(props.label ?? '数据')}…` : props.error ? `${(props.label ?? '数据')}加载失败` : `暂无${(props.label ?? '数据')}`}</b>
    <span>{props.error ? errorMessage(props.error) : props.empty ? '当前运行尚未产生数据，或没有对应记录。' : '请稍候'}</span>
    {props.retry && !props.pending && <button class="inline-action" type="button" disabled={props.busy} onClick={props.retry}><RefreshCw size={12}/>{props.busy ? '正在刷新…' : '重新加载'}</button>}
  </div>;
    };
}, { name: "AsyncState", props: ["pending", "error", "empty", "label", "retry", "busy"], inheritAttrs: false });
