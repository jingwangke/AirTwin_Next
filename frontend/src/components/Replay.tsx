import { defineComponent, shallowRef, computed, watch } from 'vue';
import { watchLifecycle } from '../composables/lifecycle';
import { useLiveDark } from '../composables/liveTheme';
import { tracksFrom, positionAt } from '../api/replay';
import { formatScale, scaleDistance } from './scene/MapOrientation';
import type { Building, SceneDocument } from '../api/buildingGeometry';
const colors = ['#0f6b78', '#b45309', '#6d5bd0', '#15803d', '#b91c1c', '#345e96', '#805f38', '#537758'];
const darkColors = ['#69baca', '#e0a65f', '#ab9deb', '#73c198', '#e18087', '#86aedf', '#c7a17e', '#a1c0a4'];
export const Replay = defineComponent((props: {
    value: unknown;
    focusedId?: string;
    onFocus?: (id:string)=>void;
    bounds?:SceneDocument['bounds'];
    buildings?:Building[];
    onTime?: (time:number)=>void;
}, { slots }) => {
    const tracks = computed(() => tracksFrom(props.value));
    const dark=useLiveDark();
    const localFocus=shallowRef('');
    const time = shallowRef(0), setTime = (next: typeof time.value | ((previous: typeof time.value) => typeof time.value)) => { time.value = typeof next === "function" ? (next as (previous: typeof time.value) => typeof time.value)(time.value) : next; }, playing = shallowRef(false), setPlaying = (next: typeof playing.value | ((previous: typeof playing.value) => typeof playing.value)) => { playing.value = typeof next === "function" ? (next as (previous: typeof playing.value) => typeof playing.value)(playing.value) : next; }, speed = shallowRef(1), setSpeed = (next: typeof speed.value | ((previous: typeof speed.value) => typeof speed.value)) => { speed.value = typeof next === "function" ? (next as (previous: typeof speed.value) => typeof speed.value)(speed.value) : next; };
    const end = computed(() => Math.max(0, ...tracks.value.map(t => t.timesSeconds[t.timesSeconds.length - 1])));
    watch(time,t=>props.onTime?.(t),{immediate:true});
    watchLifecycle(() => {
        if (!playing.value)
            return;
        let last = performance.now();
        const timer = setInterval(() => { const now = performance.now(); const delta = (now - last) / 1000 * speed.value; last = now; setTime(t => Math.min(end.value, t + delta)); }, 50);
        return () => clearInterval(timer);
    }, () => [playing.value, speed.value, end.value]);
    watchLifecycle(() => {
        if (time.value >= end.value)
            setPlaying(false);
    }, () => [time.value, end.value]);
    const selected=computed(()=>tracks.value.find(track=>track.uavId===(props.focusedId??localFocus.value)));
    const setFocus=(id:string)=>{localFocus.value=id;props.onFocus?.(id);};
    const map=computed(()=>{
        let x0=0,y0=0,x1=props.bounds?.widthM??0,y1=props.bounds?.lengthM??0;
        for(const track of tracks.value)for(const [x,y] of track.points){
            x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);
        }
        const span=Math.max(x1-x0,y1-y0,50), pad=span*.08;
        const toPath=(rings:Building['rings'])=>rings.map(r=>r.map(([x,y],i)=>`${i?'L':'M'}${x},${-y}`).join('')+'Z').join('');
        return {x0,y0,x1,y1,span,pad,outline:(props.buildings??[]).map(b=>toPath(b.rings)).join(' '),
            routes:tracks.value.map((track,i)=>({track,i,points:track.points.map(([x,y])=>`${x},${-y}`).join(' ')}))};
    });
    return () => {
        if(!tracks.value.length)return <div class="map-placeholder">该结果不含可回放的多机轨迹。</div>;
        const {x0,y0,x1,y1,span,pad,outline,routes}=map.value;
        const palette=dark.value?darkColors:colors, radius=span*.009, textSize=span*.022;
        const point=selected.value?positionAt(selected.value,time.value):null;
        const distance=scaleDistance(span*.16);
        const ticks=(low:number,high:number)=>low===high?[low]:[low,(low+high)/2,high];
        const order=selected.value?[...routes.filter(r=>r.track!==selected.value),...routes.filter(r=>r.track===selected.value)]:routes;
        return <div class="live-replay trajectory-replay">
          <div class="trajectory-legend" role="group" aria-label="航迹图例">
            <button type="button" aria-pressed={!selected.value} onClick={()=>setFocus('')}>全部无人机</button>
            {routes.map(({track,i})=><button type="button" key={track.uavId} aria-pressed={selected.value===track}
              style={{'--route-color':palette[i%palette.length]}} onClick={()=>setFocus(selected.value===track?'':track.uavId)}><i/>{track.uavId}</button>)}
            <small>○ 起点 · □ 终点 · ▶ 航向</small>
          </div>
          <svg viewBox={`${x0-pad} ${-y1-pad} ${x1-x0+2*pad} ${y1-y0+2*pad}`} role="img" aria-label="无人机规划轨迹回放" preserveAspectRatio="xMidYMid meet">
            <g class="trajectory-axes" stroke="currentColor" stroke-width={span*.001}>
              <path d={`M${x0},${-y1}V${-y0}H${x1}`} fill="none"/>
              {ticks(x0,x1).map(x=><g key={x}><line x1={x} y1={-y0} x2={x} y2={-y0+radius}/><text stroke="none" x={x} y={-y0+textSize*1.45} text-anchor="middle" font-size={textSize}>{Math.round(x)}</text></g>)}
              {ticks(y0,y1).map(y=><g key={y}><line x1={x0-radius} y1={-y} x2={x0} y2={-y}/><text stroke="none" x={x0-radius*1.4} y={-y+textSize*.32} text-anchor="end" font-size={textSize}>{Math.round(y)}</text></g>)}
              <text stroke="none" x={x1} y={-y0+textSize*2.7} text-anchor="end" font-size={textSize}>东向 X / m</text>
              <text stroke="none" x={x0} y={-y1-textSize} font-size={textSize}>↑ 北向 Y / m</text>
            </g>
            {outline&&<path class="trajectory-buildings" aria-label="建筑轮廓底图" d={outline} fill-rule="evenodd" vector-effect="non-scaling-stroke"/>}
            {order.map(({track,i})=>{
              const [x,y]=positionAt(track,time.value), color=palette[i%palette.length], focused=selected.value===track;
              const start=track.points[0],goal=track.points.at(-1)!;
              const before=positionAt(track,time.value-.5),after=positionAt(track,time.value+.5);
              const dx=after[0]-before[0],dy=before[1]-after[1];
              const angle=Math.atan2(dy,dx)*180/Math.PI;
              return <g key={track.uavId} opacity={selected.value&&!focused ? .23 : 1}>
                <polyline points={routes[i].points} fill="none" stroke={color} stroke-width={focused?3.5:2} vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
                {focused&&<><circle cx={start[0]} cy={-start[1]} r={radius} fill="var(--map-canvas)" stroke={color} stroke-width={span*.002}/>
                  <rect x={goal[0]-radius} y={-goal[1]-radius} width={radius*2} height={radius*2} fill="var(--map-canvas)" stroke={color} stroke-width={span*.002}/></>}
                {dx||dy?<path transform={`translate(${x} ${-y}) rotate(${angle})`} d={`M${radius*1.5},0 L${-radius},${radius*.8} L${-radius},${-radius*.8} Z`} fill={color}/>:<circle cx={x} cy={-y} r={radius*.7} fill={color}/>}
                {focused&&<text class="trajectory-focus-label" x={x+radius*1.6} y={-y-radius} font-size={textSize*1.15}>{track.uavId}</text>}
              </g>;
            })}
            <g aria-label="比例尺">
              <line x1={x1-distance} x2={x1} y1={-y1-radius*2} y2={-y1-radius*2} stroke="currentColor" stroke-width={span*.002}/>
              <text x={x1-distance/2} y={-y1-radius*3} text-anchor="middle" font-size={textSize}>{formatScale(distance)}</text>
            </g>
          </svg>
          <div class="live-actions"><button class="btn secondary" disabled={end.value===0} onClick={()=>{
            if(time.value>=end.value)setTime(0);setPlaying(!playing.value);
          }}>{playing.value?'暂停':'播放'}</button><button class="btn secondary" onClick={()=>{setPlaying(false);setTime(0);}}>复位</button>
          <label>倍速<select value={speed.value} onChange={(e:Event)=>setSpeed(Number((e.target as HTMLSelectElement).value))}>{[.5,1,2,4].map(s=><option key={s} value={s}>{s}×</option>)}</select></label>
          <input aria-label="回放时刻" type="range" min={0} max={end.value} step={.1} value={time.value} onInput={(e:Event)=>{setPlaying(false);setTime(Number((e.target as HTMLInputElement).value));}}/>
          <span>{time.value.toFixed(1)} / {end.value.toFixed(1)} s</span>
          {point&&<span class="trajectory-selected-position">{selected.value!.uavId} · X {point[0].toFixed(1)} / Y {point[1].toFixed(1)} / H {point[2].toFixed(1)} m</span>}</div>
        </div>;
    };
}, { name: "Replay", props: ["value","onTime","focusedId","onFocus","bounds","buildings"], inheritAttrs: false });
