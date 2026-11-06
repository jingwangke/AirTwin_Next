import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue';
import { watchLifecycle } from '../../composables/lifecycle';
import type { LayerKey } from '../../types';
import { MAP_H, MAP_W, SCENE } from './sceneData';
interface SceneMapProps {
    layers: Record<LayerKey, boolean>;
    selectedUavId: string;
    onSelectUav: (id: string) => void;
}
const SERVING_CELL: Record<string, string> = {
    'uav-01': 'BS-01',
    'uav-02': 'BS-03',
    'uav-03': 'BS-05',
};
const DroneIcon = defineComponent((props: {
    color: string;
}, { slots }) => {
    return () => {
        return (<g>
      <rect x={-4} y={-3} width={8} height={6} rx={1.2} fill="#fff" stroke={props.color} stroke-width={1.1}/>
      <line x1={-3} y1={-2} x2={-7} y2={-6} stroke={props.color} stroke-width={0.9}/>
      <line x1={3} y1={-2} x2={7} y2={-6} stroke={props.color} stroke-width={0.9}/>
      <line x1={-3} y1={2} x2={-7} y2={6} stroke={props.color} stroke-width={0.9}/>
      <line x1={3} y1={2} x2={7} y2={6} stroke={props.color} stroke-width={0.9}/>
      <circle cx={-7} cy={-6} r={2.2} fill="#fff" stroke={props.color} stroke-width={0.8}/>
      <circle cx={7} cy={-6} r={2.2} fill="#fff" stroke={props.color} stroke-width={0.8}/>
      <circle cx={-7} cy={6} r={2.2} fill="#fff" stroke={props.color} stroke-width={0.8}/>
      <circle cx={7} cy={6} r={2.2} fill="#fff" stroke={props.color} stroke-width={0.8}/>
      <circle cx={0} cy={0} r={1} fill={props.color}/>
    </g>);
    };
}, { name: "DroneIcon", props: ["color"], inheritAttrs: false });
export const SceneMap = defineComponent((props: SceneMapProps, { slots }) => {
    const handleDroneKeyDown = (event: KeyboardEvent, id: string) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            props.onSelectUav(id);
        }
    };
    return () => {
        return (<svg class="scene-svg" viewBox={`0 0 ${MAP_W} ${MAP_H}`} preserveAspectRatio="xMidYMid slice" role="img" aria-label="五山校区三维场景，包含建筑、基站、覆盖栅格和巡检航线">
      <defs>
        <clipPath id="campusClip">
          <path d={SCENE.campusPath}/>
        </clipPath>
        <pattern id="sceneGrid" width="48" height="48" patternUnits="userSpaceOnUse">
          <path d="M48 0H0V48" fill="none" stroke="#D2DDE2" stroke-width="0.5"/>
        </pattern>
        <radialGradient id="covTeal" cx="50%" cy="50%" r="50%">
          <stop offset="0" stop-color="#14B8A6" stop-opacity="0.5"/>
          <stop offset="0.45" stop-color="#0F766E" stop-opacity="0.22"/>
          <stop offset="1" stop-color="#0F766E" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="covCyan" cx="50%" cy="50%" r="50%">
          <stop offset="0" stop-color="#0E7490" stop-opacity="0.5"/>
          <stop offset="0.45" stop-color="#155E75" stop-opacity="0.22"/>
          <stop offset="1" stop-color="#155E75" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="covAmber" cx="50%" cy="50%" r="50%">
          <stop offset="0" stop-color="#F59E0B" stop-opacity="0.5"/>
          <stop offset="0.45" stop-color="#B45309" stop-opacity="0.22"/>
          <stop offset="1" stop-color="#B45309" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="covBlue" cx="50%" cy="50%" r="50%">
          <stop offset="0" stop-color="#60A5FA" stop-opacity="0.5"/>
          <stop offset="0.45" stop-color="#1D4ED8" stop-opacity="0.22"/>
          <stop offset="1" stop-color="#1D4ED8" stop-opacity="0"/>
        </radialGradient>
        <filter id="coverageBlur" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="14"/>
        </filter>
        <filter id="buildingShadow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="1.2"/>
        </filter>
        <pattern id="nfzHatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <line x1="0" y1="0" x2="0" y2="7" stroke="#DC2626" stroke-width="0.8" stroke-opacity="0.3"/>
        </pattern>
      </defs>

      <rect x={0} y={0} width={MAP_W} height={MAP_H} fill="#E2E9EC"/>
      <rect x={0} y={0} width={MAP_W} height={MAP_H} fill="url(#sceneGrid)" opacity={0.35}/>

      <g opacity={0.42} aria-hidden="true">
        {SCENE.outerBuildings.map((building) => (<g key={building.id}>
            {building.sides.map((side, index) => (<path key={index} d={side.d} fill={side.fill}/>))}
            <path d={building.top} fill="#D8E2E6" stroke="#C2D0D6" stroke-width={0.3}/>
          </g>))}
      </g>

      <path d={SCENE.campusPath} fill="#D5E5DA" stroke="#4F7764" stroke-width={1.4}/>
      <path d={SCENE.campusPath} fill="none" stroke="#FFFFFF" stroke-width={3.5}/>

      {props.layers.coverage && (<g clip-path="url(#campusClip)" aria-hidden="true">
          {SCENE.coverage.map((shape) => (<g key={shape.id}>
              <path d={shape.path} fill={`url(#${shape.gradient})`} filter="url(#coverageBlur)" opacity={0.9}/>
              {shape.rings.map((ring, index) => (<path key={index} d={ring} fill="none" stroke={shape.color} stroke-width={0.6} opacity={0.14} stroke-dasharray={index === 2 ? '2 3' : undefined}/>))}
            </g>))}
        </g>)}

      <g aria-hidden="true">
        {SCENE.roads.map((road) => (<g key={road.id}>
            <path d={road.path} fill="none" stroke="#C5D5DB" stroke-width={10} stroke-linecap="round" stroke-linejoin="round"/>
            <path d={road.path} fill="none" stroke="#FFFFFF" stroke-width={7} stroke-linecap="round" stroke-linejoin="round"/>
            <path d={road.path} fill="none" stroke="#C9D7DD" stroke-width={0.7} stroke-dasharray="3 6" opacity={0.9}/>
          </g>))}
      </g>

      {props.layers.buildings && (<g aria-hidden="true">
          {SCENE.buildings.map((building) => (<g key={building.id}>
              <path d={building.shadow} fill="#7D939E" opacity={0.32} filter="url(#buildingShadow)"/>
              {building.sides.map((side, index) => (<path key={index} d={side.d} fill={side.fill} stroke="#748D97" stroke-width={0.35} stroke-opacity={0.65}/>))}
              <path d={building.top.d} fill={building.top.fill} stroke={building.top.stroke} stroke-width={building.top.strokeWidth}/>
              {building.bands.map((band, index) => (<line key={index} x1={band.x1} y1={band.y1} x2={band.x2} y2={band.y2} stroke="#E8F0F2" stroke-width={0.45} opacity={0.55}/>))}
              {building.seam && (<line x1={building.seam.x1} y1={building.seam.y1} x2={building.seam.x2} y2={building.seam.y2} stroke="#8EA3AC" stroke-width={0.45} opacity={0.45}/>)}
              {building.roof && (<rect x={building.roof.x} y={building.roof.y} width={building.roof.w} height={building.roof.h} rx={0.8} fill="#B8C9D0" stroke="#8FA6AF" stroke-width={0.3}/>)}
            </g>))}
        </g>)}

      {props.layers.coverage && (<g clip-path="url(#campusClip)" style={{ mixBlendMode: 'multiply' }} opacity={0.45} aria-hidden="true">
          {SCENE.coverage.map((shape) => (<path key={shape.id} d={shape.path} fill={`url(#${shape.gradient})`} filter="url(#coverageBlur)"/>))}
        </g>)}

      <path d={SCENE.campusPath} fill="none" stroke="#6F8F7E" stroke-width={1} opacity={0.55}/>

      {props.layers.nfz && (<g aria-hidden="true">
          <path d={SCENE.nfzPath} fill="#DC2626" opacity={0.08}/>
          <path d={SCENE.nfzPath} fill="url(#nfzHatch)" opacity={0.65}/>
          <path d={SCENE.nfzPath} fill="none" stroke="#DC2626" stroke-width={1.2} stroke-dasharray="4 3"/>
          <rect x={SCENE.nfzLabel.x - 30} y={SCENE.nfzLabel.y - 8} width={60} height={15} rx={3} fill="#fff" stroke="#E8B4B4" stroke-width={0.6}/>
          <text x={SCENE.nfzLabel.x} y={SCENE.nfzLabel.y + 2.5} fill="#B91C1C" font-size={6.5} text-anchor="middle" font-family="Microsoft YaHei">
            禁飞区 NFZ-01
          </text>
        </g>)}

      {props.layers.links && (<g aria-hidden="true">
          {SCENE.drones.map((drone) => {
                    const bs = SCENE.baseStations.find((station) => station.label === SERVING_CELL[drone.id]);
                    if (!bs)
                        return null;
                    return (<line key={`link-${drone.id}`} x1={bs.screen.x} y1={bs.screen.y} x2={drone.screen.x} y2={drone.screen.y} stroke="#0F6B78" stroke-width={0.7} stroke-dasharray="2 4" opacity={0.35}/>);
                })}
        </g>)}

      {props.layers.route && (<g aria-hidden="true">
          <path d={SCENE.routeAir} fill="none" stroke="#FFFFFF" stroke-width={4.5} stroke-linecap="round" opacity={0.95}/>
          <path d={SCENE.routeAir} fill="none" stroke="#0B5F6B" stroke-width={2} stroke-linecap="round"/>
          <path d={SCENE.routeGround} fill="none" stroke="#0B5F6B" stroke-width={0.8} opacity={0.22} stroke-dasharray="2 4"/>
          {SCENE.waypoints.map((point, index) => {
                    const color = point.kind === 'start' ? '#15803D' : point.kind === 'end' ? '#B45309' : '#0F6B78';
                    const radius = point.kind === 'mid' ? 2 : 3.6;
                    return <circle key={index} cx={point.x} cy={point.y} r={radius} fill="#fff" stroke={color} stroke-width={1.1}/>;
                })}
          <rect x={SCENE.waypoints[1].x - 26} y={SCENE.waypoints[1].y - 17} width={52} height={13} rx={3} fill="#fff" stroke="#D5E1E5" stroke-width={0.5}/>
          <text x={SCENE.waypoints[1].x} y={SCENE.waypoints[1].y - 8} fill="#0F6B78" font-size={6.2} text-anchor="middle" font-family="Microsoft YaHei">
            巡检航线 A-03
          </text>
        </g>)}

      <g aria-hidden="true">
        {SCENE.baseStations.map((station) => {
                const { screen } = station;
                return (<g key={station.id}>
              <circle cx={screen.x} cy={screen.y} r={19} fill="none" stroke={station.color} stroke-width={0.6} opacity={0.22} stroke-dasharray="1.5 3"/>
              <circle cx={screen.x} cy={screen.y} r={11} fill="#fff" stroke={station.color} stroke-width={0.8} opacity={0.85}/>
              <circle cx={screen.x} cy={screen.y} r={2.8} fill={station.color}/>
              <line x1={screen.x} y1={screen.y} x2={screen.x} y2={screen.y - 26} stroke={station.color} stroke-width={1.2}/>
              <path d={`M${screen.x - 4.5} ${screen.y - 24} L${screen.x} ${screen.y - 32} L${screen.x + 4.5} ${screen.y - 24} Z`} fill="none" stroke={station.color} stroke-width={1}/>
              <line x1={screen.x - 3.5} y1={screen.y - 30} x2={screen.x + 3.5} y2={screen.y - 30} stroke={station.color} stroke-width={0.7} opacity={0.7}/>
              {station.showLabel && (<g>
                  <rect x={station.labelBelow ? screen.x + 7 : screen.x + 9} y={station.labelBelow ? screen.y + 8 : screen.y - 39} width={32} height={14} rx={3} fill="#fff" stroke="#D5E1E5" stroke-width={0.5}/>
                  <text x={station.labelBelow ? screen.x + 12 : screen.x + 14} y={station.labelBelow ? screen.y + 17.5 : screen.y - 29.5} fill="#374151" font-size={6.3} font-family="Bahnschrift">
                    {station.label}
                  </text>
                  {[0, 1, 2].map((bar) => (<rect key={bar} x={(station.labelBelow ? screen.x + 7 : screen.x + 9) + 24} y={(station.labelBelow ? screen.y + 8 : screen.y - 39) + 9 - bar * 2.2} width={1.5} height={1.3} fill={station.color} opacity={0.45 + bar * 0.16}/>))}
                </g>)}
            </g>);
            })}
      </g>

      <g aria-hidden="true">
        {SCENE.drones.map((drone) => {
                const selected = drone.id === props.selectedUavId;
                return (<g key={drone.id} onClick={() => props.onSelectUav(drone.id)} onKeydown={(event: any) => handleDroneKeyDown(event, drone.id)} style={{ cursor: 'pointer' }} tabindex={0} role="button" aria-label={`选择 ${drone.name}`}>
              <line x1={drone.ground.x} y1={drone.ground.y} x2={drone.screen.x} y2={drone.screen.y} stroke="#94A3B8" stroke-width={0.7} stroke-dasharray="2 3" opacity={0.6}/>
              <ellipse cx={drone.ground.x} cy={drone.ground.y} rx={9} ry={4.5} fill="none" stroke={drone.color} stroke-width={0.6} opacity={0.35}/>
              {selected && (<circle cx={drone.screen.x} cy={drone.screen.y} r={14} fill="#FFF7ED" stroke={drone.color} stroke-width={0.9} opacity={0.9}/>)}
              <g transform={`translate(${drone.screen.x}, ${drone.screen.y})`}>
                <DroneIcon color={drone.color}/>
              </g>
            </g>);
            })}
      </g>

      <g aria-hidden="true">
        {SCENE.labels.map((label) => (<text key={label.text} x={label.x} y={label.y} fill="#5B6B73" font-size={label.size} opacity={label.opacity} text-anchor="middle" letter-spacing={label.spacing} font-family="Microsoft YaHei">
            {label.text}
          </text>))}
      </g>
    </svg>);
    };
}, { name: "SceneMap", props: ["layers", "selectedUavId", "onSelectUav"], inheritAttrs: false });
