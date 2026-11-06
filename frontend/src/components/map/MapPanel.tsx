import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../../composables/lifecycle';
import { AlertTriangle, Compass, Crosshair, Layers, Maximize2, Ruler, Route } from "lucide-vue-next";
import { useConsoleStore } from '../../store/consoleStore';
import type { ConsoleData, LayerKey } from '../../types';
import { getDroneScreen, MAP_H, MAP_W } from '../scene/sceneData';
import { SceneMap } from '../scene/SceneMap';
import { USE_MOCK } from '../../api/client';
interface MapPanelProps {
    data: ConsoleData;
}
const LAYERS: Array<{
    key: LayerKey;
    label: string;
    icon?: boolean;
}> = [
    { key: 'buildings', label: '建筑' },
    { key: 'coverage', label: '覆盖' },
    { key: 'links', label: '链路' },
    { key: 'nfz', label: '禁飞区' },
    { key: 'route', label: '航线', icon: true },
];
export const MapPanel = defineComponent((props: MapPanelProps, { slots }) => {
    const layers = useConsoleStore((state) => state.layers);
    const toggleLayer = useConsoleStore((state) => state.toggleLayer);
    const selectedUavId = useConsoleStore((state) => state.selectedUavId);
    const selectUav = useConsoleStore((state) => state.selectUav);
    const setSelectedObject = useConsoleStore((state) => state.setSelectedObject);
    const setInspectorTab = useConsoleStore((state) => state.setInspectorTab);
    const showToast = useConsoleStore((state) => state.showToast);
    const selectedUav = computed(() => props.data.uavs.find((uav) => uav.id === selectedUavId.value) ?? props.data.uavs[0]);
    const screen = computed(() => getDroneScreen(selectedUav.value?.id ?? '') ?? { x: 700, y: 260 });
    const calloutLeft = computed(() => Math.min(screen.value.x + 22, MAP_W - 238));
    const calloutTop = computed(() => Math.max(76, screen.value.y - 46));
    const handleSelectUav = (id: string) => {
        selectUav.value(id);
        const uav = props.data.uavs.find((item) => item.id === id);
        if (uav) {
            setSelectedObject.value({ type: 'uav', id: uav.id, name: uav.name });
            setInspectorTab.value('object');
        }
    };
    return () => {
        return (<section class="map-panel" aria-label="三维场景">
      {USE_MOCK ? <SceneMap layers={layers.value} selectedUavId={selectedUav.value?.id ?? ''} onSelectUav={handleSelectUav}/> : <div class="map-placeholder">真实地图待接入 · 当前仅展示 API 数据，未加载 Cesium</div>}

      <div class="map-toolbar">
        <div class="layerbox" role="group" aria-label="图层开关">
          {LAYERS.map((layer) => (<button key={layer.key} type="button" class={`layer-chip ${layers.value[layer.key] ? 'on' : ''}`} aria-pressed={layers.value[layer.key]} onClick={() => toggleLayer.value(layer.key)}>
              {layer.icon ? <Route size={11} aria-hidden/> : <span class="layer-dot" aria-hidden/>}
              {layer.label}
            </button>))}
        </div>
      </div>

      <div class="map-tools">
        <div class="tool-group" role="group" aria-label="视图模式">
          <button type="button" class="seg on" aria-pressed="true">3D</button>
          <button type="button" class="seg" aria-pressed="false" onClick={() => showToast.value({ title: '2D 视图将在 CesiumMap 接入后开放', tone: 'info' })}>
            2D
          </button>
        </div>
        <div class="tool-group">
          <button type="button" class="tool-btn" title="测量（待接入）" aria-label="测量" disabled>
            <Ruler size={13}/>
          </button>
          <button type="button" class="tool-btn" title="指北（待接入）" aria-label="指北" disabled>
            <Compass size={13}/>
          </button>
          <button type="button" class="tool-btn" title="定位到当前 UAV" aria-label="定位到当前 UAV" onClick={() => showToast.value({ title: 'UAV 相机定位待接入', tone: 'info' })}>
            <Crosshair size={13}/>
          </button>
          <button type="button" class="tool-btn" title="适配全图" aria-label="适配全图" onClick={() => showToast.value({ title: '地图适配功能待接入', tone: 'info' })}>
            <Maximize2 size={13}/>
          </button>
        </div>
      </div>

      {selectedUav.value && USE_MOCK && <div class="uav-pop" style={{
                    left: `${(calloutLeft.value / MAP_W) * 100}%`,
                    top: `${(calloutTop.value / MAP_H) * 100}%`,
                }}>
        <div class="uav-head">
          <div class="uav-title">
            <span class="uav-mark" aria-hidden/>
            {selectedUav.value.name}
          </div>
          <div class="uav-state">{selectedUav.value.mode === 'follow' ? '跟随中' : selectedUav.value.mode === 'auto' ? '自动' : '待命'}</div>
        </div>
        <div class="uav-grid">
          <div class="uav-cell"><div class="k">高度</div><div class="v num">{selectedUav.value.altitude}<small>m</small></div></div>
          <div class="uav-cell"><div class="k">速度</div><div class="v num">{selectedUav.value.speed}<small>m/s</small></div></div>
          <div class="uav-cell"><div class="k">电量</div><div class="v num">{selectedUav.value.battery}<small>%</small></div></div>
        </div>
        <div class="uav-foot">
          <span>航线 A-03 · 任务 {selectedUav.value.progress}%</span>
          <span class={selectedUav.value.sinr < 3 ? 'warn' : ''}>
            {selectedUav.value.sinr < 3 && <AlertTriangle size={9} aria-hidden/>}
            SINR {selectedUav.value.sinr.toFixed(1)} dB
          </span>
        </div>
      </div>}

      {USE_MOCK && <div class="map-scale">
        <span>CGCS2000 · 10m 栅格</span>
        <span class="scale-sep"/>
        <span class="scale-line" aria-hidden/>
        <span>200 m</span>
        <span class="scale-sep"/>
        <span>视角 38°</span>
      </div>}

      {USE_MOCK && <div class="map-legend">
        <div class="legend-head"><span><b>覆盖强度</b> · RSRP</span><span>3.5 GHz</span></div>
        <div class="legend-bar"/>
        <div class="legend-scale"><span>-120</span><span>-100</span><span>-85</span><span>-70</span><span>-60 dBm</span></div>
        <div class="legend-foot"><span>7 基站 · 92.4% 覆盖</span><span>1,679 栋建筑</span></div>
      </div>}

      <div class="map-help">
        <Layers size={8} aria-hidden/>
        <span>{USE_MOCK ? 'SVG 演示场景（非当前运行的真实地图）· 图层可独立开关' : '地图接口待接入 · 图层选择仅保存为本地 UI 状态'}</span>
      </div>
    </section>);
    };
}, { name: "MapPanel", props: ["data"], inheritAttrs: false });
