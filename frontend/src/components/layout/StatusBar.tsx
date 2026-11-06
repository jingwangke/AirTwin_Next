import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../../composables/lifecycle';
import type { SimulationRun } from '../../types';
import { USE_MOCK } from '../../api/client';
interface StatusBarProps {
    run: SimulationRun;
    savedAt?: string;
}
export const StatusBar = defineComponent((props: StatusBarProps, { slots }) => {
    return () => {
        return (<footer class="statusbar">
      <span class="status-item"><span class="status-dot"/>{USE_MOCK ? 'MOCK 演示模式 · 未连接仿真后端' : '运行快照已读取 · 非实时连接状态'}</span>
      <span class="status-sep"/>
      <span class="status-item">运行状态 {props.run.status}</span>
      <span class="status-sep"/>
      <span class="status-item">资源监控待接入</span>
      <span class="status-spacer"/>
      <span class="status-item">SSE / 遥测待接入</span>
      <span class="status-sep"/>
      <span class="status-item">{props.savedAt ? '配置已保存' : '手动保存配置'}</span>
      <span class="status-sep"/>
      <span class="status-item mono">{props.run.id} · v0.9.0</span>
    </footer>);
    };
}, { name: "StatusBar", props: ["run", "savedAt"], inheritAttrs: false });
