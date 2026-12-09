import { defineComponent } from 'vue';
import { Sparkles } from 'lucide-vue-next';
import { AgentFailureNotice } from './AgentFailureNotice';
import { agentFailure } from './agentFailure';
import { agentModelLabel,type AgentModelBinding } from './agentModels';
import { renderAgentMarkdown } from './agentMarkdown';
export interface ChatRequest {message:string;replies?:string[];clarifications?:{question:string;reply:string}[];modelProfile?:string;modelBinding?:AgentModelBinding}
export interface ChatTurn {id:string;state:string;request_json:ChatRequest;answer?:string;error_message?:string;job_id?:string}
export const AgentUserMessages=defineComponent((props:{request:ChatRequest})=>()=> <>
  <div class="agent-user-messages" aria-label="用户消息"><p class="agent-user-message">{props.request.message}</p></div>
  {props.request.clarifications?.length?props.request.clarifications.map((pair,i)=><div key={i}><div class="agent-assistant-name"><Sparkles size={16}/><b>AirTwin AI</b></div><div class="agent-answer agent-markdown">{renderAgentMarkdown(pair.question)}</div><div class="agent-user-messages"><p class="agent-user-message">{pair.reply}</p></div></div>):props.request.replies?.map((reply,i)=><div key={i} class="agent-user-messages"><p class="agent-user-message">{reply}</p></div>)}
</>,{name:'AgentUserMessages',props:['request']});
export const AgentChatHistory=defineComponent((props:{turns:ChatTurn[];onOpenJob:(id:string)=>void})=>()=> <>{props.turns.map(turn=><section key={turn.id} class="agent-history-turn" data-turn-id={turn.id}>
  <AgentUserMessages request={turn.request_json}/>
  <article class="agent-assistant-message" aria-label="历史 AI 回复"><div class="agent-assistant-name"><Sparkles size={16}/><b>AirTwin AI</b>{turn.request_json.modelBinding&&<small class="agent-message-model">{agentModelLabel(turn.request_json.modelBinding)}</small>}</div>
    {turn.answer&&<div class="agent-answer agent-markdown">{renderAgentMarkdown(turn.answer)}</div>}
    {turn.state==='FAILED'&&<AgentFailureNotice failure={agentFailure(turn)!}/>}
    {turn.state==='CANCELLED'&&<p class="agent-paused-note">这轮任务已取消。</p>}
    {turn.job_id&&<button type="button" class="btn secondary" onClick={()=>props.onOpenJob(turn.job_id!)}>查看这轮计算</button>}
  </article>
</section>)}</>,{name:'AgentChatHistory',props:['turns','onOpenJob']});
