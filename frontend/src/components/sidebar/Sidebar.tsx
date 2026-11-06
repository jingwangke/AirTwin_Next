import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../../composables/lifecycle';
import { BarChart3, Building2, Cpu, Database, LayoutGrid, Plane, Plus, RadioTower, Route, Search, Settings, Shield, } from "lucide-vue-next";
import { useConsoleStore } from '../../store/consoleStore';
import { USE_MOCK } from '../../api/client';
import type { ConsoleData, SelectedObject } from '../../types';
interface SidebarProps {
    data: ConsoleData;
    onOpenRun: (id: string) => void;
}
export const Sidebar = defineComponent((props: SidebarProps, { slots }) => {
    const selectedObject = useConsoleStore((state) => state.selectedObject);
    const setSelectedObject = useConsoleStore((state) => state.setSelectedObject);
    const setInspectorTab = useConsoleStore((state) => state.setInspectorTab);
    const openModal = useConsoleStore((state) => state.openModal);
    const showToast = useConsoleStore((state) => state.showToast);
    const select = (object: SelectedObject) => {
        setSelectedObject.value(object);
        setInspectorTab.value('object');
    };
    return () => {
        return (<aside class="sidebar" aria-label="场景资源">
      <div class="side-head">
        <div class="side-title"><span class="title-bar"/>场景资源</div>
        <div class="side-tools">
          <button type="button" class="icon-button" aria-label="搜索资源" onClick={() => openModal.value('command')}><Search size={12}/></button>
          <button type="button" class="icon-button" aria-label="新建资源" onClick={() => showToast.value({ title: '新建资源功能待接入', tone: 'info' })}><Plus size={12}/></button>
        </div>
      </div>

      <div class="tree">
        <button type="button" class={`tree-root ${selectedObject.value.type === 'scene' ? 'active' : ''}`} onClick={() => select({ type: 'scene', id: props.data.config.sceneVersion, name: props.data.config.scene })}>
          <LayoutGrid size={12}/>{props.data.config.scene}<span class="v">{props.data.config.sceneVersion}</span>
        </button>
        <button type="button" class={`tree-item ${selectedObject.value.type === 'building' ? 'active' : ''}`} onClick={() => select({ type: 'building', id: 'buildings', name: '建筑图层' })}>
          <Building2 size={12}/>建筑<span class="count">{USE_MOCK ? '1,679（示例）' : '—'}</span>
        </button>
        <button type="button" class={`tree-item ${selectedObject.value.type === 'base' ? 'active' : ''}`} onClick={() => select({ type: 'base', id: USE_MOCK ? 'bs-03' : 'base-stations', name: USE_MOCK ? 'BS-03（示例）' : '基站列表（待接入）' })}>
          <RadioTower size={12}/>基站<span class="count">{props.data.config.bsTotal}</span>
        </button>
        <button type="button" class={`tree-item ${selectedObject.value.type === 'uav' ? 'active' : ''}`} onClick={() => { const uav = props.data.uavs[0]; select({ type: 'uav', id: uav?.id ?? '', name: uav?.name ?? '暂无无人机' }); }}>
          <Plane size={12}/>无人机<span class="count">{props.data.config.uavTotal}</span>
        </button>
        <button type="button" class={`tree-item ${selectedObject.value.type === 'mission' ? 'active' : ''}`} onClick={() => select({ type: 'mission', id: 'mission-a03', name: '任务 A-03' })}>
          <Route size={12}/>任务<span class="count">{props.data.config.mission || '—'}</span>
        </button>
        <button type="button" class={`tree-item ${selectedObject.value.type === 'nfz' ? 'active' : ''}`} onClick={() => select({ type: 'nfz', id: 'nfz-01', name: '禁飞区 NFZ-01' })}>
          <Shield size={12}/>禁飞区<span class="count">{props.data.config.nfz}</span>
        </button>
        <button type="button" class="tree-item" onClick={() => openModal.value('history')}>
          <BarChart3 size={12}/>仿真运行<span class="count">查看历史</span>
        </button>
      </div>

      <div class="side-section">
        <div class="section-label"><span class="dot"/>运行队列</div>
        <button type="button" class="section-link" onClick={() => openModal.value('history')}>查看全部</button>
      </div>
      <div class="queue">
        {!props.data.queue.length && <span class="section-hint">暂无队列记录</span>}
        {props.data.queue.map((run) => (<button type="button" class={`queue-card ${run.id === props.data.run.id ? 'on' : ''}`} key={run.id} onClick={() => {
                    if (run.id !== props.data.run.id)
                        props.onOpenRun(run.id);
                }}>
            <div class="queue-top">
              <span class={`queue-dot ${run.status}`}/>
              <span class="queue-id">{run.id}</span>
              <span class={`queue-state ${run.status}`}>
                {run.status === 'queued' ? '排队中' : run.status === 'running' ? `运行中 ${run.progress ?? 0}%` : run.status === 'succeeded' ? '已完成' : run.status === 'failed' ? '失败' : '已取消'}
              </span>
            </div>
            <div class="queue-bottom"><span>{run.label}</span><span>{run.time}</span></div>
            {run.status === 'running' && <div class="queue-progress"><i style={{ width: `${run.progress ?? 0}%` }}/></div>}
          </button>))}
      </div>

      <div class="side-section">
        <div class="section-label"><span class="dot muted"/>资源</div>
        <span class="section-hint">{USE_MOCK ? '示例（非实时）' : '监控待接入'}</span>
      </div>
      {USE_MOCK ? <div class="resources">
        <div class="resource-row"><Cpu size={12}/><span>GPU</span><span class="resource-bar"><i style={{ width: '0%' }}/></span><span class="resource-value">0 / 1</span></div>
        <div class="resource-row"><Cpu size={12}/><span>CPU</span><span class="resource-bar"><i style={{ width: '37.5%' }}/></span><span class="resource-value">3 / 8</span></div>
        <div class="resource-row"><Database size={12}/><span>存储</span><span class="resource-bar"><i style={{ width: '24.8%' }}/></span><span class="resource-value">12.4G</span></div>
      </div> : <div class="resources"><span class="section-hint">暂无 GPU / CPU / 存储遥测</span></div>}

      <div class="side-spacer"/>
      <div class="side-foot">
        <span class="side-foot-item"><Database size={10}/>OSM + 校园 GIS</span>
        <button type="button" class="side-foot-item button-link" onClick={() => showToast.value({ title: '设置页待接入 /settings', tone: 'info' })}><Settings size={10}/>设置</button>
      </div>
    </aside>);
    };
}, { name: "Sidebar", props: ["data", "onOpenRun"], inheritAttrs: false });
