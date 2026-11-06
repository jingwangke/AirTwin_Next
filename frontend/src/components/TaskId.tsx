import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../composables/lifecycle';
export const TaskId = defineComponent((props: {
    id: string;
}, { slots }) => {
    const field = shallowRef<HTMLInputElement | null>(null);
    const status = shallowRef(''), setStatus = (next: typeof status.value | ((previous: typeof status.value) => typeof status.value)) => { status.value = typeof next === "function" ? (next as (previous: typeof status.value) => typeof status.value)(status.value) : next; }, busy = shallowRef(false), setBusy = (next: typeof busy.value | ((previous: typeof busy.value) => typeof busy.value)) => { busy.value = typeof next === "function" ? (next as (previous: typeof busy.value) => typeof busy.value)(busy.value) : next; };
    async function copy() {
        setBusy(true);
        setStatus('');
        try {
            if (!navigator.clipboard?.writeText)
                throw new Error('Clipboard unavailable');
            await navigator.clipboard.writeText(props.id);
            setStatus('已复制任务 ID');
        }
        catch {
            field.value?.focus();
            field.value?.select();
            setStatus('已选中 ID，请按 Ctrl+C（Mac：⌘C）复制');
        }
        finally {
            setBusy(false);
        }
    }
    return () => {
        return <div class="task-id">
    <input ref={field} aria-label={`任务 ID ${props.id}`} readonly value={props.id} title={props.id} onFocus={(e: any) => e.currentTarget.select()}/>
    <button type="button" class="task-id-copy" disabled={busy.value} onClick={() => void copy()} aria-label={`复制任务 ID ${props.id}`}>{busy.value ? '复制中…' : '复制 ID'}</button>
    <span role="status" aria-live="polite">{status.value}</span>
  </div>;
    };
}, { name: "TaskId", props: ["id"], inheritAttrs: false });
