import { defineComponent } from 'vue';
import { CircleAlert } from 'lucide-vue-next';
import type { AgentFailure } from './agentFailure';
export const AgentFailureNotice=defineComponent((props:{failure:AgentFailure})=>()=> <section class="agent-failure-notice" role="alert" aria-label={props.failure.title}>
  <CircleAlert size={19} aria-hidden="true"/>
  <div><strong>{props.failure.title}</strong><p>{props.failure.reason}</p>
    {props.failure.tool&&<details><summary>错误详情</summary><code>{props.failure.tool}</code><p>{props.failure.raw}</p></details>}
  </div>
</section>,{name:'AgentFailureNotice',props:['failure']});
