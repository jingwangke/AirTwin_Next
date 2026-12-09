import { defineAsyncComponent, defineComponent, shallowRef, computed, Teleport } from 'vue';
import { watchLifecycle } from '../composables/lifecycle';
import { useLiveDark } from '../composables/liveTheme';
import { parseRadioResult, radioSourceLabel, RADIO_LAYER_SCHEMA_VERSION } from '../api/radioResultData';
import { fillRssForDisplay } from '../api/radioDisplay';
import { oldLayerNotice, radioColor, radioProbe, radioMetrics, type RadioMetric } from '../api/radioMetrics';
import { radioSummary } from '../api/radioSummary';
import type { Building, SceneDocument } from '../api/buildingGeometry';
import { RadioMetricLegend, RadioMetricSelect } from './RadioMetricControls';
import { probeAt, RadioProbePopup, type RadioProbe } from './RadioProbePopup';
import { formatScale, scaleDistance } from './scene/MapOrientation';
import type { RadioOverlayShape } from './RadioOverlay';
const RadioSurfaceView=defineAsyncComponent(()=>import('./RadioSurfaceView'));
const BuildingScene=defineAsyncComponent(()=>import('./BuildingScene'));
type RadioView='flat'|'overlay'|'surface';
export type ActiveRadioLayer={activeHeightM:number;activeMetric:RadioMetric};
export const RadioResult = defineComponent((props: {
    value: unknown;
    project?:string;
    onBrowseScene?:()=>void;
    onStationFocus?:(id:string)=>void;
    onLayerSelection?:(selection:ActiveRadioLayer|undefined)=>void;
    version?:number;
    document?:SceneDocument;
    buildings?:Building[];
    buildingStatus?:string;
    controlsTarget?:string;
    initialHeight?:number;
}, { slots }) => {
    const dark=useLiveDark();
    const data = computed(() => parseRadioResult(props.value)), canvas = shallowRef<HTMLCanvasElement | null>(null);
    const index = shallowRef<number>(), metric = shallowRef<RadioMetric>('rssDbm'), probe = shallowRef<RadioProbe|null>(null);
    const view=shallowRef<RadioView>(props.project?'overlay':'flat'), shape=shallowRef<RadioOverlayShape>('surface');
    const overlayVisible=shallowRef(true),opacity=shallowRef(.65),buildingsVisible=shallowRef(true);
    const scenePoint=shallowRef<RadioProbe|null>(null);
    const updateScenePoint=(point:RadioProbe|null)=>{scenePoint.value=point;};
    const setIndex = (value: number) => { index.value = value; };
    const layer = computed(() => {
        const layers=data.value?.layers;
        return (index.value===undefined?layers?.find(l=>l.heightM===props.initialHeight):layers?.[index.value])??layers?.[0];
    });
    watchLifecycle(()=>{
        const height=layer.value?.heightM;
        props.onLayerSelection?.(height===undefined?undefined:{activeHeightM:height,activeMetric:metric.value});
    },()=>[layer.value?.heightM,metric.value]);
    const nativeOnly=computed(()=>data.value?.radioLayerSchemaVersion===RADIO_LAYER_SCHEMA_VERSION);
    const displayRss=computed(()=>nativeOnly.value&&layer.value&&data.value
        ?fillRssForDisplay(layer.value.cellCenters,layer.value.rssDbm,data.value.gridResolutionM,radioMetrics.rssDbm.low):null);
    const overlayData=computed(()=>({layers:layer.value?[layer.value]:[],gridResolutionM:data.value?.gridResolutionM,
        radioLayerSchemaVersion:data.value?.radioLayerSchemaVersion}));
    const geometry = computed(() => {
        if (!data.value || !layer.value)
            return null;
        const g = data.value.gridResolutionM;
        let xmin=Infinity,ymin=Infinity,xmax=-Infinity,ymax=-Infinity;
        for(const [x,y] of layer.value.cellCenters){xmin=Math.min(xmin,x);ymin=Math.min(ymin,y);xmax=Math.max(xmax,x);ymax=Math.max(ymax,y);}
        const bounds=props.document?.bounds;
        return bounds?{x:0,y:0,w:bounds.widthM,h:bounds.lengthM,g}:{x:xmin-g/2,y:ymin-g/2,w:xmax-xmin+g,h:ymax-ymin+g,g};
    });
    const threshold=computed(()=>(props.value as {communicationRiskRule?:{highBelowRssDbm?:number}}|null)?.communicationRiskRule?.highBelowRssDbm);
    const stats=computed(()=>layer.value?radioSummary(layer.value,threshold.value):null);
    watchLifecycle(() => {
        probe.value=null;
        const currentLayer=layer.value,currentGeometry=geometry.value;
        const ctx = canvas.value?.getContext('2d');
        if (!ctx || !currentLayer || !currentGeometry)
            return;
        ctx.fillStyle = dark.value?'#2c343b':'#dfe5e8';
        ctx.fillRect(0, 0, 800, 500);
        const scale = Math.min(800 / currentGeometry.w, 500 / currentGeometry.h), ox = (800 - currentGeometry.w * scale) / 2, oy = (500 - currentGeometry.h * scale) / 2;
        ctx.save();
        ctx.beginPath();ctx.rect(ox,oy,currentGeometry.w*scale,currentGeometry.h*scale);ctx.clip();
        const shown=metric.value==='rssDbm'?displayRss.value??currentLayer.rssDbm:currentLayer[metric.value];
        currentLayer.cellCenters.forEach((p, i) => {
            const v = shown?.[i];
            if (v == null)
                return;
            ctx.fillStyle = radioColor(metric.value, v,dark.value);
            ctx.fillRect(ox + (p[0] - currentGeometry.g / 2 - currentGeometry.x) * scale, oy + (currentGeometry.y + currentGeometry.h - p[1] - currentGeometry.g / 2) * scale, currentGeometry.g * scale + .1, currentGeometry.g * scale + .1);
        });
        ctx.fillStyle=dark.value?'#20282caa':'#e4e9edb8';
        ctx.strokeStyle=dark.value?'#adbec7':'#425660';
        ctx.lineWidth=.8;
        for(const building of props.buildings??[]){
            ctx.beginPath();
            for(const ring of building.rings){
                ring.forEach(([x,y],i)=>{
                    const cx=ox+(x-currentGeometry.x)*scale,cy=oy+(currentGeometry.y+currentGeometry.h-y)*scale;
                    if(i===0)ctx.moveTo(cx,cy);else ctx.lineTo(cx,cy);
                });
                ctx.closePath();
            }
            if(!nativeOnly.value&&building.height>=currentLayer.heightM)ctx.fill('evenodd');
            ctx.stroke();
        }
        ctx.restore();
        const distance=scaleDistance(90/scale), bar=distance*scale;
        ctx.fillStyle=dark.value?'#2c343b':'#e9edf0';
        ctx.fillRect(640,452,148,36);
        ctx.fillStyle=dark.value?'#e3e6e9':'#25292e';
        ctx.font='14px sans-serif';
        ctx.textAlign='center';
        ctx.fillText(formatScale(distance),768-bar/2,468);
        ctx.fillRect(768-bar,475,bar,2);
        ctx.fillText('↑ N',658,476);
    }, () => [canvas.value, layer.value, metric.value, geometry.value,dark.value,props.buildings,nativeOnly.value,displayRss.value]);
    return () => {
        const currentLayer=layer.value,currentGeometry=geometry.value;
        if (!data.value || !currentLayer || !currentGeometry)
            return <div class="map-placeholder">无线图格式不受支持或数据不完整，请查看原始结果。</div>;
        const summary=stats.value!, selectedPoint=view.value==='flat'?probe.value:scenePoint.value;
        const format=(value:number|null)=>value===null?'—':`${value.toFixed(2)} dBm`;
        const controls=<section class="radio-result-context">
          <h3>覆盖统计 · {currentLayer.heightM} m</h3>
          <dl class="result-facts">
            <dt>平均 RSS</dt><dd>{format(summary.mean)}</dd><dt>最低 RSS</dt><dd>{format(summary.min)}</dd>
            <dt>有效 / 室外网格</dt><dd>{summary.samples.toLocaleString()} / {summary.outdoor?.toLocaleString()??'—'}</dd>
            <dt>室外数据完整率</dt><dd>{summary.completeness===null?'—':`${summary.completeness.toFixed(1)}%`}</dd>
            {nativeOnly.value?<><dt>有效 / 室内网格</dt><dd>{summary.indoorSamples.toLocaleString()} / {summary.indoor?.toLocaleString()??'—'}</dd></>
              :<><dt>建筑内排除</dt><dd>{summary.indoor?.toLocaleString()??'—'}</dd>
              {currentLayer.sampleSource&&<><dt>历史直达 / 遮挡补算</dt><dd>{summary.direct.toLocaleString()} / {summary.shadow.toLocaleString()}</dd></>}</>}
            {summary.missing!==null&&summary.missing>0&&<><dt>室外缺样</dt><dd>{summary.missing.toLocaleString()}</dd></>}
            <dt>{summary.missing?'RSS 达标率下限':'RSS 达标率'}</dt><dd>{summary.coverage===null?'—':`${summary.coverage.toFixed(1)}%`}</dd>
          </dl>
          {summary.coverage!==null&&<p>门限 {threshold.value} dBm{nativeOnly.value?'':summary.missing?'；历史结果有缺样。':summary.direct+summary.shadow?'；含历史模型补算。':''}</p>}
          <h3>图层控制</h3><div class="radio-result-toolbar">
            {data.value.layers.length>1
                ? <label>当前图层高度<select value={data.value.layers.indexOf(currentLayer)} onChange={(e: Event) => setIndex(Number((e.target as HTMLSelectElement).value))}>{data.value.layers.map((l, i) => <option key={l.heightM} value={i}>{l.heightM} 米</option>)}</select></label>
                : <span>当前图层高度：<b>{currentLayer.heightM} 米</b></span>}
            <RadioMetricSelect metric={metric.value} onChange={value => {metric.value=value;}}/>
            <label>视图<select aria-label="无线覆盖视图" value={view.value} onChange={(e:Event)=>{scenePoint.value=null;probe.value=null;view.value=(e.target as HTMLSelectElement).value as RadioView;}}>
                <option value="overlay" disabled={!props.project}>三维建筑 + 热力图</option>
                <option value="flat">二维建筑底图 + 热力图</option>
                <option value="surface">独立三维曲面</option>
            </select></label>
            {view.value==='overlay'&&<>
            <label class="overlay-toggle"><input type="checkbox" checked={overlayVisible.value} onChange={(e:Event)=>{overlayVisible.value=(e.target as HTMLInputElement).checked;scenePoint.value=null;}}/> 显示热力图</label>
            {nativeOnly.value&&<label class="overlay-toggle"><input type="checkbox" checked={buildingsVisible.value} onChange={(e:Event)=>{buildingsVisible.value=(e.target as HTMLInputElement).checked;scenePoint.value=null;}}/> 显示建筑</label>}
            <label>不透明度 {Math.round(opacity.value*100)}%<input type="range" aria-label="热力图不透明度" min=".15" max="1" step=".05" value={opacity.value} disabled={!overlayVisible.value} onInput={(e:Event)=>{opacity.value=Number((e.target as HTMLInputElement).value);}}/></label>
            <label>叠加形态<select disabled={!overlayVisible.value} value={shape.value} onChange={(e:Event)=>{shape.value=(e.target as HTMLSelectElement).value as RadioOverlayShape;}}>
              <option value="surface">三维曲面</option><option value="slice">水平切片</option>
            </select></label>
            </>}
            <RadioMetricLegend metric={metric.value}/>
          </div>{!currentLayer[metric.value] && <p role="status">{oldLayerNotice}</p>}
          {view.value!=='surface'&&props.buildingStatus&&<p role="status">{props.buildingStatus}</p>}
          {selectedPoint&&<p role="status">{selectedPoint.coordinates}<br/>{selectedPoint.value}</p>}
        </section>;
        const info=radioMetrics[metric.value];
        return <div class={['live-replay','radio-result',view.value==='overlay'&&'radio-result--immersive']}>
        <div class="result-parameter-strip"><span>高度 {currentLayer.heightM} m</span><span>网格 {currentGeometry.g} m</span><span>{info.label}{info.unit&&` (${info.unit})`}</span>{props.version!==undefined&&<span>数据 v{props.version}</span>}</div>
        {props.controlsTarget?<Teleport to={props.controlsTarget} defer>{controls}</Teleport>:controls}
    {view.value==='overlay' ? <div class="radio-building-view" aria-label="三维建筑无线覆盖叠加">
        {props.project&&props.document&&props.version!==undefined
          ? <BuildingScene project={props.project} document={props.document} version={props.version} hideBuildings={!buildingsVisible.value} radioView={true} onBrowseScene={props.onBrowseScene} onStationFocus={props.onStationFocus}
              radioOverlay={overlayVisible.value?{value:overlayData.value,metric:metric.value,shape:shape.value,opacity:opacity.value,onProbe:updateScenePoint}:undefined}/>
          : <div class="scene-message" role="status">{props.buildingStatus??'尚未读取该任务的区域版本，无法叠加三维建筑。'}</div>}
      </div> : view.value==='surface'
      ? <RadioSurfaceView layer={currentLayer} grid={currentGeometry.g} metric={metric.value} x={currentGeometry.x} y={currentGeometry.y} width={currentGeometry.w} length={currentGeometry.h} radioLayerSchemaVersion={data.value.radioLayerSchemaVersion} onProbe={updateScenePoint}/>
      : <canvas ref={canvas} width={800} height={500} style={{ width: '100%', minHeight: 0, flex: 1, objectFit: 'contain' }} aria-label="真实无线图，局部东-北坐标" onClick={(e: any) => {
                const rect = e.currentTarget.getBoundingClientRect(), display = Math.min(rect.width / 800, rect.height / 500), px = (e.clientX - rect.left - (rect.width - 800 * display) / 2) / display, py = (e.clientY - rect.top - (rect.height - 500 * display) / 2) / display;
                if(px>=640&&px<=788&&py>=452&&py<=488){probe.value=null;return;}
                const scale = Math.min(800 / currentGeometry.w, 500 / currentGeometry.h), x = currentGeometry.x + (px - (800 - currentGeometry.w * scale) / 2) / scale, y = currentGeometry.y + currentGeometry.h - (py - (500 - currentGeometry.h * scale) / 2) / scale;
                const i = currentLayer.cellCenters.findIndex(p => Math.abs(p[0] - x) <= currentGeometry.g / 2 && Math.abs(p[1] - y) <= currentGeometry.g / 2);
                if (!canvas.value || i<0) {probe.value=null;return;}
                const point=currentLayer.cellCenters[i];
                const source=radioSourceLabel(currentLayer.sampleSource?.[i]);
                probe.value=probeAt(e,canvas.value,[radioProbe(metric.value,currentLayer[metric.value]?.[i]),source].filter(Boolean).join(' · '),
                    `X ${point[0].toFixed(1)} m · Y ${point[1].toFixed(1)} m · 高度 ${currentLayer.heightM} m`);
            }}/>}
        {view.value==='flat' && probe.value && <RadioProbePopup point={probe.value} onDismiss={()=>{probe.value=null;}}/>}</div>;
    };
}, { name: "RadioResult", props: ["value","project","version","document","buildings","buildingStatus","controlsTarget","initialHeight","onBrowseScene","onStationFocus","onLayerSelection"], inheritAttrs: false });
