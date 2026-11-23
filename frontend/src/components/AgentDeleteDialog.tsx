import { defineComponent, shallowRef, watch, nextTick, onScopeDispose } from 'vue';
import { X } from 'lucide-vue-next';

/** A native nested modal stays above the assistant's own modal and traps focus. */
export const AgentDeleteDialog=defineComponent((props:{open:boolean;title?:string;busy:boolean;error?:string;onCancel:()=>void;onConfirm:()=>void})=>{
  const panel=shallowRef<HTMLDialogElement|null>(null),cancel=shallowRef<HTMLButtonElement|null>(null);
  watch(()=>props.open,async open=>{await nextTick();if(open&&!panel.value?.open){panel.value?.showModal();cancel.value?.focus();}else if(!open)panel.value?.close();},{immediate:true});
  const close=()=>{if(!props.busy)props.onCancel();};
  onScopeDispose(()=>panel.value?.close());
  return()=> <dialog ref={panel} role="alertdialog" class="agent-delete-dialog" aria-labelledby="agent-delete-title" aria-describedby="agent-delete-description" onCancel={(e:Event)=>{e.preventDefault();e.stopPropagation();close();}}>
    <header><h2 id="agent-delete-title">删除对话？</h2><button type="button" class="agent-icon" disabled={props.busy} aria-label="关闭删除确认" onClick={close}><X size={18}/></button></header>
    <p class="agent-delete-title-preview">{props.title}</p><p id="agent-delete-description">这条对话将从列表中删除。计算记录和文件会保留，已提交的计算继续运行。</p>
    {props.error&&<p class="agent-error" role="alert">{props.error}</p>}
    <footer><button ref={cancel} type="button" class="btn secondary" disabled={props.busy} onClick={close}>取消</button><button type="button" class="btn agent-danger-button" disabled={props.busy} onClick={props.onConfirm}>{props.busy?'删除中…':'删除对话'}</button></footer>
  </dialog>;
},{name:'AgentDeleteDialog',props:['open','title','busy','error','onCancel','onConfirm']});
