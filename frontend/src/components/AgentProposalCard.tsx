import { defineComponent, shallowRef } from 'vue';
import { Navigation2, Radio, ShieldCheck, SlidersHorizontal, Trash2 } from 'lucide-vue-next';
import { renderAgentMarkdown } from './agentMarkdown';

export const AgentProposalCard = defineComponent((props: {
    title: string; kind?: string; description?: string; facts: [string, string][]; parameters?: unknown;
    deletion: boolean; busy: boolean; allowed: boolean; onRevise: () => void; onDiscard: () => void;
    onConfirm: (acknowledgeDeletion: boolean) => void;
}) => {
    // The parent keys the card by run and proposal hash, so consent applies to one proposal only.
    const acknowledged = shallowRef(false);
    return () => {
        const Icon = props.deletion ? Trash2 : props.kind === 'RADIO_MAP' ? Radio : props.kind === 'FLEET_PLAN' ? Navigation2 : props.kind === 'VALIDATE_SCENE' ? ShieldCheck : SlidersHorizontal;
        const canConfirm = props.allowed && !props.busy && (!props.deletion || acknowledged.value);
        return <section class="agent-proposal-card" aria-label="执行方案">
            <header><h3><Icon size={16} aria-hidden="true"/>{props.title}</h3><span class="agent-proposal-status">等待确认 · 尚未执行</span></header>
            {props.description&&<div class="agent-markdown">{renderAgentMarkdown(props.description)}</div>}
            {props.facts.length>0&&<dl class="agent-facts">{props.facts.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
            {props.parameters!=null&&<details class="agent-proposal-json"><summary>查看完整 JSON 参数</summary><pre>{JSON.stringify(props.parameters,null,2)}</pre></details>}
            {props.deletion&&<label class="agent-delete-check"><input type="checkbox" checked={acknowledged.value} disabled={props.busy}
                onChange={(event: Event)=>{acknowledged.value=(event.target as HTMLInputElement).checked;}}/>我确认删除上述资源，此操作不可恢复</label>}
            {!props.allowed&&<p class="agent-error" role="status">当前方案无法确认执行，请检查权限或刷新对话。</p>}
            <footer>
                <button type="button" class="btn primary" disabled={!canConfirm} onClick={()=>{if(canConfirm)props.onConfirm(props.deletion&&acknowledged.value);}}>确认执行</button>
                <button type="button" class="btn secondary" disabled={props.busy} onClick={props.onRevise}>修改要求</button>
                <button type="button" class="btn agent-ghost" disabled={props.busy} onClick={props.onDiscard}>放弃方案</button>
            </footer>
        </section>;
    };
},{name:'AgentProposalCard',props:['title','kind','description','facts','parameters','deletion','busy','allowed','onRevise','onDiscard','onConfirm']});
