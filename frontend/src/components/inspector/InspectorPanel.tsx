import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../../composables/lifecycle';
import { AlertTriangle, Check, Download, ExternalLink, FileText, Lock, MapPin, Play, Save, Sparkles, } from "lucide-vue-next";
import { useConsoleStore } from '../../store/consoleStore';
import { useMutation } from "@tanstack/vue-query";
import { errorMessage, getArtifactDownload, USE_MOCK } from '../../api/client';
import { useEvidence, useResults } from '../../api/queries';
import { AsyncState } from '../AsyncState';
import type { ConsoleData, InspectorTab } from '../../types';
interface InspectorPanelProps {
    data: ConsoleData;
    isSaving: boolean;
    isStarting: boolean;
    onSave: () => void;
    onRun: () => void;
    onOpenAi: () => void;
    onOpenEvidence: () => void;
}
const TABS: Array<{
    key: InspectorTab;
    label: string;
}> = [
    { key: 'params', label: '运行参数' },
    { key: 'object', label: '对象属性' },
    { key: 'ai', label: 'AI 辅助' },
];
export const InspectorPanel = defineComponent((props: InspectorPanelProps, { slots }) => {
    const inspectorTab = useConsoleStore((state) => state.inspectorTab);
    const setInspectorTab = useConsoleStore((state) => state.setInspectorTab);
    const selectedObject = useConsoleStore((state) => state.selectedObject);
    const showToast = useConsoleStore((state) => state.showToast);
    const evidence = useEvidence(props.data.ai?.id, inspectorTab.value === 'ai');
    const { logs } = useResults(props.data.run.id);
    const download = reactive(useMutation({
        mutationFn: (artifactId: string) => getArtifactDownload(props.data.run.id, artifactId),
        onSuccess: (url) => {
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.target = '_blank';
            anchor.rel = 'noopener noreferrer';
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            showToast.value({ title: '已打开产物下载地址', detail: '下载是否完成请查看浏览器下载列表', tone: 'info' });
        },
        onError: (error) => showToast.value({ title: '无法下载产物', detail: errorMessage(error), tone: 'error' }),
    }));
    const selectedUav = computed(() => props.data.uavs.find((uav) => uav.id === selectedObject.value.id || selectedObject.value.type === 'uav' && uav.id === selectedObject.value.id));
    const uav = computed(() => selectedUav.value);
    const objectFields = computed(() => (() => {
        if (selectedObject.value.type === 'uav') {
            if (!uav.value)
                return [['对象类型', '无人机'], ['状态', '当前快照中没有此无人机']];
            return [
                ['对象类型', '无人机'],
                ['对象 ID', uav.value.id],
                ['任务', uav.value.mission],
                ['状态', uav.value.status === 'online' ? '在线' : '待命'],
                ['高度 / 速度', `${uav.value.altitude} m / ${uav.value.speed} m/s`],
                ['服务小区', uav.value.servingCell],
                ['RSRP / SINR', `${uav.value.rsrp.toFixed(1)} dBm / ${uav.value.sinr.toFixed(1)} dB`],
                ['电量', `${uav.value.battery}%`],
            ];
        }
        if (!USE_MOCK)
            return [['对象类型', selectedObject.value.type], ['对象 ID', selectedObject.value.id], ['状态', '详细对象接口待接入']];
        if (selectedObject.value.type === 'base') {
            return [
                ['对象类型', '基站'],
                ['对象 ID', 'bs-03'],
                ['状态', '在线'],
                ['频段', '3.5 GHz / 100 MHz'],
                ['发射功率', '20 W'],
                ['天线高度', '25 m'],
                ['覆盖半径', '约 420 m'],
                ['所属场景', '五山校区 v3'],
            ];
        }
        if (selectedObject.value.type === 'mission') {
            return [
                ['对象类型', '巡检任务'],
                ['任务 ID', 'A-03'],
                ['状态', '执行中'],
                ['执行无人机', 'UAV-02'],
                ['航点数', '13'],
                ['任务进度', '58%'],
                ['预计剩余', '09:42'],
                ['避让规则', '禁飞区 / 最低高度 60 m'],
            ];
        }
        if (selectedObject.value.type === 'nfz') {
            return [
                ['对象类型', '禁飞区'],
                ['对象 ID', 'NFZ-01'],
                ['状态', '生效中'],
                ['区域面积', '0.42 km²'],
                ['最低高度', '0 m'],
                ['最高高度', '120 m'],
                ['生效时间', '全天'],
                ['影响资产', '航线 A-03 已避让'],
            ];
        }
        return [
            ['对象类型', '场景'],
            ['场景版本', '五山校区 v3'],
            ['建筑数量', '1,679'],
            ['场景范围', '2,440.5 × 3,039.5 m'],
            ['坐标系统', 'CGCS2000'],
            ['数据源', 'OSM + 校园 GIS'],
            ['快照哈希', '8f2c'],
            ['状态', '已锁定'],
        ];
    })());
    return () => {
        return (<aside class="inspector" aria-label="参数与属性面板">
      <div class="inspector-tabs" role="tablist" aria-label="检查器视图">
        {TABS.map((tab) => (<button key={tab.key} type="button" role="tab" aria-selected={inspectorTab.value === tab.key} class={`itab ${inspectorTab.value === tab.key ? 'on' : ''}`} onClick={() => setInspectorTab.value(tab.key)}>
            {tab.key === 'ai' && <Sparkles size={10}/>}
            {tab.label}
            {tab.key === 'ai' && <span class="ai-dot"/>}
          </button>))}
      </div>

      <div class="inspector-body">
        {inspectorTab.value === 'params' && (<>
            <div class="ins-section">
              <div class="ins-title"><span>场景与模型</span><span class="hint">已锁定 {props.data.config.sceneVersion}</span></div>
              <div class="fields">
                <div class="field"><span class="k">场景版本</span><span class="v">{props.data.config.scene} {props.data.config.sceneVersion} <Lock size={10}/></span></div>
                <div class="field"><span class="k">频段 / 带宽</span><span class="v">{props.data.config.band} <span class="unit">/ {props.data.config.bandwidth}</span></span></div>
                <div class="field"><span class="k">传播模型</span><span class="v">{props.data.config.model}</span></div>
                <div class="field"><span class="k">栅格精度</span><span class="v">{props.data.config.grid}</span></div>
                <div class="field"><span class="k">仿真边界</span><span class="v">{props.data.config.boundary} <span class="unit">{props.data.config.boundaryPoints} 点</span></span></div>
              </div>
            </div>

            <div class="ins-section">
              <div class="ins-title"><span>参与资源</span><span class="hint">仅启用项参与计算</span></div>
              <div class="asset-grid">
                <div class="asset"><span class="asset-icon"><RadioTowerIcon /></span><span><span class="al">基站</span><span class="av">{props.data.config.bsEnabled} <small>/ {props.data.config.bsTotal} 启用</small></span></span></div>
                <div class="asset"><span class="asset-icon"><DroneIcon /></span><span><span class="al">无人机</span><span class="av">{props.data.config.uavEnabled} <small>/ {props.data.config.uavTotal} 在线</small></span></span></div>
                <div class="asset"><span class="asset-icon"><RouteIcon /></span><span><span class="al">任务</span><span class="av">{props.data.config.mission} <small>东侧巡检</small></span></span></div>
                <div class="asset"><span class="asset-icon"><ShieldIcon /></span><span><span class="al">禁飞区</span><span class="av">{props.data.config.nfz} <small>已生效</small></span></span></div>
              </div>
            </div>

            <div class="ins-section">
              <div class="ins-title"><span>参数校验</span><span class="hint">{USE_MOCK ? '演示校验结果' : '服务端校验接口待接入'}</span></div>
              {USE_MOCK &&
                    <div class="checks">
                <div class="check"><span class="check-icon"><Check size={8}/></span>场景版本已锁定<span class="ck">v3</span></div>
                <div class="check"><span class="check-icon"><Check size={8}/></span>基站坐标与天线参数有效<span class="ck">7 / 7</span></div>
                <div class="check"><span class="check-icon"><Check size={8}/></span>航线避开禁飞区<span class="ck">A-03</span></div>
                <div class="check"><span class="check-icon"><Check size={8}/></span>无人机电量 ≥ 30%<span class="ck">72%</span></div>
              </div>}
            </div>

            <div class="ins-section">
              <div class="ins-title"><span>变更对比</span><span class="hint">{props.data.comparison.baseline} → {props.data.comparison.current}</span></div>
              {USE_MOCK && props.data.run.id === 'R-0248' ? <div class="diff-card">
                <div class="diff-top"><span>BS-03 发射功率</span><b>已修改</b></div>
                <div class="diff-row"><span>30 W</span><span class="val"><em>→ 20 W</em></span></div>
                <div class="diff-note">其他参数未变更 · 预计覆盖率 +0.3%</div>
              </div> : <div class="object-note">配置差异接口待接入；结果指标请使用“对比运行”。</div>}
            </div>

            <div class="ins-section">
              <div class="ins-title"><span>预计输出</span><span class="hint">运行完成后可下载</span></div>
              <div class="outputs">
                {props.data.outputs.map((output) => (<button type="button" class="output" key={output.id} disabled={download.isPending || props.data.run.status !== 'succeeded'} title={props.data.run.status !== 'succeeded' ? '运行完成后可下载' : '下载产物'} onClick={() => download.mutate(output.id)}>
                    <FileText size={10}/>
                    <span class="oname">{output.name}</span>
                    <span class="osize">{output.size}</span>
                    <Download size={9} class="download-icon"/>
                  </button>))}
              </div>
              {!props.data.outputs.length && <span class="hint">暂无输出产物</span>}
              <div class="envline"><span>{download.isPending ? '正在获取下载地址…' : '资源预估待接入'}</span><span>以服务端结果为准</span></div>
            </div>

            <div class="ins-section">
              <div class="ins-title"><span>运行日志</span><span class="hint">快照 {props.data.run.configHash}</span></div>
              <AsyncState pending={logs.isPending} error={logs.error} empty={!logs.data?.length} label="运行日志" retry={() => void logs.refetch()} busy={logs.isFetching}/>
              <div class="logbox">
                {!logs.isError && logs.data?.slice(0, 3).map((log, index) => (<div class="logline" key={index}><span>{log.at}</span>{log.message}</div>))}
              </div>
            </div>
          </>)}

        {inspectorTab.value === 'object' && (<>
            <div class="object-head">
              <div class="object-icon"><MapPin size={16}/></div>
              <div>
                <div class="object-name">{selectedObject.value.name}</div>
                <div class="object-type">{objectFields.value[0][1]} · {selectedObject.value.id}</div>
              </div>
              <span class="badge watch">只读快照</span>
            </div>
            <div class="ins-section">
              <div class="ins-title"><span>对象属性</span><span class="hint">只读</span></div>
              <div class="object-fields">
                {objectFields.value.map(([key, value]) => (<div class="object-field" key={key}><span class="k">{key}</span><span class="v">{value}</span></div>))}
              </div>
            </div>
            <div class="object-note">
              <AlertTriangle size={12}/>
              <span>对象属性来自当前场景快照，修改请回到“运行参数”。</span>
            </div>
            <button type="button" class="inline-action" onClick={() => showToast.value({ title: '地图定位待接入', detail: 'Phase 1 保留 SVG 示意图，不执行相机定位', tone: 'info' })}>
              <MapPin size={11}/>在地图中定位
            </button>
          </>)}

        {inspectorTab.value === 'ai' && !props.data.ai && <AsyncState empty label="AI 建议"/>}
        {inspectorTab.value === 'ai' && props.data.ai && (<>
            <div class="ai-panel-head">
              <div class="ai-panel-icon"><Sparkles size={14}/></div>
              <div>
                <div class="ai-panel-title">运行优化建议</div>
                <div class="ai-panel-sub">{props.data.ai.basis}</div>
              </div>
            </div>
            <div class="ai-suggestion">
              <div class="ai-suggestion-title">{props.data.ai.title}</div>
              <div class="ai-suggestion-desc">{props.data.ai.summary}</div>
              <div class="ai-change">
                <span>{props.data.ai.currentValue}</span>
                <span class="arrow">→</span>
                <b>{props.data.ai.proposedValue}</b>
              </div>
              <div class="ai-impact"><span>预计影响</span><b>{props.data.ai.impact}</b></div>
            </div>
            <div class="ins-section">
              <div class="ins-title"><span>判断依据</span><span class="hint">{evidence.data?.length ?? '—'} 条证据</span></div>
              <AsyncState pending={evidence.isPending} error={evidence.error} empty={!evidence.data?.length} label="建议依据" retry={() => void evidence.refetch()} busy={evidence.isFetching}/>
              <ul class="evidence-list">
                {!evidence.isError && evidence.data?.map((item, index) => <li key={index}>{item}</li>)}
              </ul>
            </div>
            <div class="ai-prompt-box">
              <div class="ai-prompt-label">继续追问</div>
              <textarea placeholder="例如：为什么 BS-06 会影响西湖？" rows={2}/>
              <button type="button" class="inline-action" onClick={() => showToast.value({ title: 'AI 对话将在后端 /ai/chat 接入后开放', tone: 'info' })}>
                <Sparkles size={11}/>生成解释
              </button>
            </div>
            <div class="object-note">
              <AlertTriangle size={12}/>
              <span>应用建议会创建新的场景快照，不会覆盖 {props.data.run.id}。</span>
            </div>
          </>)}
      </div>

      <div class="inspector-actions">
        {inspectorTab.value === 'params' && (<>
            <button type="button" class="btn secondary" onClick={props.onSave} disabled={props.isSaving}><Save size={12}/>{props.isSaving ? '保存中…' : '保存配置'}</button>
            <button type="button" class="btn primary" onClick={props.onRun} disabled={props.isStarting}><Play size={12}/>{props.isStarting ? '创建中…' : '运行新仿真'}<span class="kbd">⌘↵</span></button>
          </>)}
        {inspectorTab.value === 'object' && (<>
            <button type="button" class="btn secondary" onClick={() => setInspectorTab.value('params')}>返回参数</button>
            <button type="button" class="btn primary" onClick={() => showToast.value({ title: '对象编辑面板待接入 PATCH /assets/:id', tone: 'info' })}>编辑对象</button>
          </>)}
        {inspectorTab.value === 'ai' && (<>
            <button type="button" class="btn secondary" onClick={props.onOpenEvidence} disabled={!props.data.ai}><ExternalLink size={12}/>查看依据</button>
            <button type="button" class="btn primary" onClick={props.onOpenAi} disabled={!props.data.ai || props.isStarting}><Play size={12}/>{props.isStarting ? '创建中…' : '应用并重跑'}</button>
          </>)}
      </div>
      <div class="run-note">将创建新运行 · 不覆盖当前 {props.data.run.id}</div>
    </aside>);
    };
}, { name: "InspectorPanel", props: ["data", "isSaving", "isStarting", "onSave", "onRun", "onOpenAi", "onOpenEvidence"], inheritAttrs: false });
const RadioTowerIcon = defineComponent((props: {}, { slots }) => {
    return () => {
        return <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M12 21V9"/><path d="M8.5 21h7"/><path d="M7 7.5a7 7 0 0 1 10 0"/><path d="M9.5 10a4 4 0 0 1 5 0"/><circle cx="12" cy="4.5" r="1.1" fill="currentColor" stroke="none"/></svg>;
    };
}, { name: "RadioTowerIcon", props: [], inheritAttrs: false });
const DroneIcon = defineComponent((props: {}, { slots }) => {
    return () => {
        return <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="9.2" y="9.2" width="5.6" height="5.6" rx="1.4"/><path d="M9.2 9.2 5.4 5.4M14.8 9.2l3.8-3.8M9.2 14.8l-3.8 3.8M14.8 14.8l3.8 3.8"/><circle cx="4.2" cy="4.2" r="2.2"/><circle cx="19.8" cy="4.2" r="2.2"/><circle cx="4.2" cy="19.8" r="2.2"/><circle cx="19.8" cy="19.8" r="2.2"/></svg>;
    };
}, { name: "DroneIcon", props: [], inheritAttrs: false });
const RouteIcon = defineComponent((props: {}, { slots }) => {
    return () => {
        return <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h3a3 3 0 0 0 3-3V8a3 3 0 0 1 3-3h-1"/></svg>;
    };
}, { name: "RouteIcon", props: [], inheritAttrs: false });
const ShieldIcon = defineComponent((props: {}, { slots }) => {
    return () => {
        return <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M12 3 20 6v5c0 5-3.4 8.4-8 10-4.6-1.6-8-5-8-10V6l8-3Z"/><path d="m9 12 2 2 4-4"/></svg>;
    };
}, { name: "ShieldIcon", props: [], inheritAttrs: false });
