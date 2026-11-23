import { defineComponent, shallowRef, watch, nextTick, onScopeDispose } from 'vue';
import { X, ShieldCheck } from 'lucide-vue-next';

export const AgentApprovalDialog=defineComponent((props:{open:boolean;title:string;description?:string;facts:[string,string][];parameters?:unknown;deletion:boolean;busy:boolean;allowed:boolean;error?:string;onClose:()=>void;onConfirm:(acknowledged:boolean)=>void})=>{
  const panel=shallowRef<HTMLDialogElement|null>(null),cancel=shallowRef<HTMLButtonElement|null>(null),acknowledged=shallowRef(false);
  watch(()=>props.open,async open=>{acknowledged.value=false;await nextTick();if(open&&!panel.value?.open){panel.value?.showModal();cancel.value?.focus();}else if(!open)panel.value?.close();},{immediate:true});
  const close=()=>{if(!props.busy)props.onClose();};
  onScopeDispose(()=>panel.value?.close());
  return()=> <dialog ref={panel} role="alertdialog" class="agent-delete-dialog agent-approval-dialog" aria-labelledby="agent-approval-title" onCancel={(e:Event)=>{e.preventDefault();e.stopPropagation();close();}}>
    <header><h2 id="agent-approval-title"><ShieldCheck size={20}/>确认执行</h2><button type="button" class="agent-icon" aria-label="关闭执行确认" disabled={props.busy} onClick={close}><X size={18}/></button></header>
    <div class="agent-approval-body"><h3>{props.title}</h3>
      {props.description&&<p class="agent-approval-summary">{props.description}</p>}
      {!!props.facts.length&&<dl class="agent-facts">{props.facts.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
      {props.parameters!=null&&<details class="agent-approval-parameters"><summary>完整参数</summary><pre>{JSON.stringify(props.parameters,null,2)}</pre></details>}
      {props.deletion&&<label class="agent-delete-check"><input type="checkbox" checked={acknowledged.value} onChange={(e:Event)=>acknowledged.value=(e.target as HTMLInputElement).checked}/>我确认删除上述资源，此操作不可恢复</label>}
      {!props.allowed&&<p role="alert" class="agent-error">当前账号没有执行该计算的权限。</p>}
      {props.error&&<p role="alert" class="agent-error">{props.error}</p>}
    </div><footer><button ref={cancel} type="button" class="btn secondary" disabled={props.busy} onClick={close}>暂不执行</button><button type="button" class={['btn',props.deletion?'agent-danger-button':'primary']} disabled={props.busy||!props.allowed||(props.deletion&&!acknowledged.value)} onClick={()=>props.onConfirm(acknowledged.value)}>{props.busy?'正在提交…':props.deletion?'确认删除':'确认执行'}</button></footer>
  </dialog>;
},{name:'AgentApprovalDialog',props:['open','title','description','facts','parameters','deletion','busy','allowed','error','onClose','onConfirm']});
