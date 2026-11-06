import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../../composables/lifecycle';
import { AlertTriangle, ArrowUpRight, CheckCircle2, Download, GitCompare, Info, RadioTower, Sparkles, Square, Table2, Terminal, XCircle, } from "lucide-vue-next";
import { useConsoleStore } from '../../store/consoleStore';
import { useResults } from '../../api/queries';
import { AsyncState } from '../AsyncState';
import type { AreaRow, ConsoleData, EventItem, ResultTab, RunStatus, Uav } from '../../types';
interface ResultsPanelProps {
    data: ConsoleData;
    runStatus: RunStatus;
    progress: number;
    isCanceling: boolean;
    onCancel: () => void;
    onOpenCompare: () => void;
    onOpenEvidence: () => void;
    onOpenAi: () => void;
}
const TAB_LABELS: Array<{
    key: ResultTab;
    label: string;
    icon: typeof Table2;
}> = [
    { key: 'coverage', label: '覆盖统计', icon: Table2 },
    { key: 'links', label: '链路明细', icon: RadioTower },
    { key: 'events', label: '事件', icon: AlertTriangle },
    { key: 'logs', label: '运行日志', icon: Terminal },
];
const STATUS_BADGE: Record<AreaRow['status'], string> = {
    ok: 'badge ok',
    watch: 'badge watch',
    bad: 'badge bad',
};
const STATUS_LABEL: Record<AreaRow['status'], string> = {
    ok: '正常',
    watch: '关注',
    bad: '弱覆盖',
};
const RUN_STATUS_LABEL: Record<RunStatus, string> = {
    queued: '排队中',
    running: '运行中',
    succeeded: '已完成',
    failed: '失败',
    canceled: '已取消',
};
function downloadCsv(filename: string, rows: Array<Array<string | number>>) {
    const csv = rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(',')).join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const href = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = href;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(href);
}
const CoverageTable = defineComponent((props: {
    areas: AreaRow[];
}, { slots }) => {
    return () => {
        return (<table class="data-table coverage-table">
      <thead>
        <tr>
          <th>区域</th>
          <th>建筑</th>
          <th>覆盖率</th>
          <th>Δ 对比</th>
          <th>平均 RSRP</th>
          <th>边缘 SINR</th>
          <th>最差小区</th>
          <th>状态</th>
        </tr>
      </thead>
      <tbody>
        {props.areas.map((area) => {
                const total = area.id === 'all';
                return (<tr key={area.id} class={total ? 'total' : ''}>
              <td><span class="area-name">{area.name}</span></td>
              <td class="num-cell">{area.buildings.toLocaleString('zh-CN')}</td>
              <td>
                <div class="cov-cell">
                  <span class="cbar"><i style={{ width: `${area.coverage}%` }}/></span>
                  <span class="cv">{area.coverage.toFixed(1)}%</span>
                </div>
              </td>
              <td class={`delta ${area.delta >= 0 ? 'up' : 'down'}`}>
                {area.delta >= 0 ? '+' : ''}{area.delta.toFixed(1)}
              </td>
              <td class="num-cell">{area.rsrp.toFixed(1)}</td>
              <td class="num-cell">{area.sinr.toFixed(1)}</td>
              <td class="muted-cell">{area.worstCell}</td>
              <td>{total ? <span class="muted-cell">—</span> : <span class={STATUS_BADGE[area.status]}>{STATUS_LABEL[area.status]}</span>}</td>
            </tr>);
            })}
      </tbody>
    </table>);
    };
}, { name: "CoverageTable", props: ["areas"], inheritAttrs: false });
const LinksTable = defineComponent((props: {
    uavs: Uav[];
}, { slots }) => {
    return () => {
        return (<table class="data-table">
      <thead>
        <tr>
          <th>链路</th>
          <th>服务小区</th>
          <th>RSRP</th>
          <th>SINR</th>
          <th>路径损耗</th>
          <th>高度</th>
          <th>状态</th>
        </tr>
      </thead>
      <tbody>
        {props.uavs.map((uav) => (<tr key={uav.id}>
            <td><span class="area-name">{uav.name} ↔ {uav.servingCell}</span></td>
            <td class="muted-cell">{uav.servingCell}</td>
            <td class="num-cell">{uav.rsrp.toFixed(1)} dBm</td>
            <td class={`num-cell ${uav.sinr < 3 ? 'text-warn' : ''}`}>{uav.sinr.toFixed(1)} dB</td>
            <td class="num-cell">{uav.pathLoss.toFixed(1)} dB</td>
            <td class="num-cell">{uav.altitude} m</td>
            <td><span class={`badge ${uav.sinr < 3 ? 'bad' : 'ok'}`}>{uav.sinr < 3 ? '弱链路' : '正常'}</span></td>
          </tr>))}
      </tbody>
    </table>);
    };
}, { name: "LinksTable", props: ["uavs"], inheritAttrs: false });
const EventList = defineComponent((props: {
    events: EventItem[];
}, { slots }) => {
    const icons = computed(() => ({
        warning: <AlertTriangle size={13}/>,
        info: <Info size={13}/>,
        success: <CheckCircle2 size={13}/>,
        error: <XCircle size={13}/>,
    }));
    return () => {
        return (<div class="event-table">
      {props.events.map((event: EventItem) => (<div class="event-row" key={event.id}>
          <span class={`event-icon ${event.severity}`}>{icons.value[event.severity]}</span>
          <div class="event-main">
            <div class="event-title">{event.title}</div>
            <div class="event-detail">{event.detail}</div>
          </div>
          <div class="event-meta">
            <span>{event.source}</span>
            <span class="num">{event.at}</span>
          </div>
        </div>))}
    </div>);
    };
}, { name: "EventList", props: ["events"], inheritAttrs: false });
export const ResultsPanel = defineComponent((props: ResultsPanelProps, { slots }) => {
    const resultTab = useConsoleStore((state) => state.resultTab);
    const setResultTab = useConsoleStore((state) => state.setResultTab);
    const showToast = useConsoleStore((state) => state.showToast);
    const results = useResults(props.data.run.id);
    const active = computed(() => results[resultTab.value]);
    const areas = computed(() => results.coverage.data ?? []);
    const uavs = computed(() => results.links.data ?? []);
    const events = computed(() => results.events.data ?? []);
    const logs = computed(() => results.logs.data ?? []);
    const ready = computed(() => !active.value.isPending && !active.value.isError && Boolean(active.value.data?.length));
    const exportCurrent = () => {
        if (!ready.value)
            return;
        if (resultTab.value === 'coverage') {
            downloadCsv(`airtwin_${props.data.run.id}_coverage.csv`, [
                ['区域', '建筑数', '覆盖率', 'Δ对比', '平均RSRP', '边缘SINR', '最差小区', '状态'],
                ...areas.value.map((area) => [area.name, area.buildings, `${area.coverage}%`, area.delta, area.rsrp, area.sinr, area.worstCell, STATUS_LABEL[area.status]]),
            ]);
        }
        else if (resultTab.value === 'links') {
            downloadCsv(`airtwin_${props.data.run.id}_links.csv`, [
                ['UAV', '服务小区', 'RSRP', 'SINR', '路径损耗', '高度'],
                ...uavs.value.map((uav) => [uav.name, uav.servingCell, uav.rsrp, uav.sinr, uav.pathLoss, uav.altitude]),
            ]);
        }
        else if (resultTab.value === 'events') {
            downloadCsv(`airtwin_${props.data.run.id}_events.csv`, [
                ['时间', '级别', '标题', '详情', '来源'],
                ...events.value.map((event: any) => [event.at, event.severity, event.title, event.detail, event.source]),
            ]);
        }
        else {
            downloadCsv(`airtwin_${props.data.run.id}_logs.csv`, [['时间', '级别', '日志'], ...logs.value.map((log) => [log.at, log.level, log.message])]);
        }
        showToast.value({ title: 'CSV 已生成', detail: '当前视图数据已下载', tone: 'success' });
    };
    const isRunning = computed(() => props.runStatus === 'running' || props.runStatus === 'queued');
    return () => {
        return (<section class="results-panel" aria-label="仿真结果">
      <div class="result-strip" aria-live="polite">
        <div class="result-run">
          {props.data.run.id}
          <span>阶段 {props.runStatus === 'running' ? `${props.data.run.phaseIndex}/${props.data.run.totalPhases} · ${props.data.run.phase}` : RUN_STATUS_LABEL[props.runStatus]}</span>
        </div>
        <div class="result-progress"><i style={{ width: `${props.progress}%` }}/></div>
        <div class="result-pct num">{props.progress}%</div>
        <div class="result-time">{props.data.run.elapsed} / {props.data.run.total}</div>
        <div class="result-spacer"/>
        <div class="result-time">预计剩余 {props.data.run.eta}</div>
        <button type="button" class="btn-cancel" onClick={props.onCancel} disabled={!isRunning.value || props.isCanceling}>
          <Square size={9}/>{props.isCanceling ? '正在取消…' : '取消运行'}
        </button>
      </div>

      <div class="result-tabs">
        <div class="rtabs" role="tablist" aria-label="结果视图">
          {TAB_LABELS.map((tab) => (<button key={tab.key} type="button" role="tab" aria-selected={resultTab.value === tab.key} class={`rtab ${resultTab.value === tab.key ? 'on' : ''}`} onClick={() => setResultTab.value(tab.key)}>
              <tab.icon size={12}/>
              {tab.label}
              {tab.key === 'events' && <span class="cnt">{results.events.isSuccess ? events.value.length : '—'}</span>}
            </button>))}
        </div>
        <div class="tabs-spacer"/>
        <button type="button" class="tab-action" onClick={() => void active.value.refetch()} disabled={active.value.isFetching}>{active.value.isFetching ? '加载中…' : '刷新'}</button>
        <button type="button" class="tab-action" onClick={exportCurrent} disabled={!ready.value}>
          <Download size={10}/>导出 CSV
        </button>
        <button type="button" class="tab-action" onClick={props.onOpenCompare}>
          <GitCompare size={10}/>对比运行
        </button>
      </div>

      <div class="ai-strip">
        <div class="ai-badge"><Sparkles size={10}/>AI 建议</div>
        <div class="ai-text"><b>{props.data.ai?.title ?? '暂无 AI 建议'}</b><span>{props.data.ai ? ` · ${props.data.ai.summary}` : ''}</span></div>
        <button type="button" class="ai-link" onClick={props.onOpenEvidence} disabled={!props.data.ai}>
          <ArrowUpRight size={9}/>查看依据
        </button>
        <button type="button" class="ai-link strong" onClick={props.onOpenAi} disabled={!props.data.ai}>应用并重跑</button>
      </div>

      <div class="table-wrap" role="tabpanel" aria-label={TAB_LABELS.find((tab) => tab.key === resultTab.value)?.label}>
        <AsyncState pending={active.value.isPending} error={active.value.error} empty={!active.value.data?.length} label={TAB_LABELS.find((tab) => tab.key === resultTab.value)?.label} retry={() => void active.value.refetch()} busy={active.value.isFetching}/>
        {ready.value && resultTab.value === 'coverage' && <CoverageTable areas={areas.value}/>}
        {ready.value && resultTab.value === 'links' && <LinksTable uavs={uavs.value}/>}
        {ready.value && resultTab.value === 'events' && <EventList events={events.value}/>}
        {ready.value && resultTab.value === 'logs' && (<div class="log-console" role="log" aria-label="运行日志">
            {logs.value.map((log, index) => (<div class="log-row" key={`${log.at}-${index}`}>
                <span class="log-time">{log.at}</span>
                <span class={`log-level ${log.level.toLowerCase()}`}>{log.level}</span>
                <span class="log-msg">{log.message}</span>
              </div>))}
          </div>)}
      </div>

      <div class="table-foot">
        <div class="left">
          <span>{active.value.isSuccess ? `显示 ${active.value.data.length} 条记录` : '等待数据'}</span><span>·</span><span>栅格 {props.data.config.grid}</span><span>·</span><span>快照 {props.data.config.sceneVersion}</span>
        </div>
        <div class="right"><span>{active.value.dataUpdatedAt ? `读取于 ${new Date(active.value.dataUpdatedAt).toLocaleTimeString('zh-CN')}` : '尚未读取'}</span></div>
      </div>
    </section>);
    };
}, { name: "ResultsPanel", props: ["data", "runStatus", "progress", "isCanceling", "onCancel", "onOpenCompare", "onOpenEvidence", "onOpenAi"], inheritAttrs: false });
