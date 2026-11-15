import type { SceneDocument } from './buildingGeometry';
import type { Position } from './replay';
export interface InspectionPoint { id:string; position:Position; dwellSeconds:number }
export interface InspectionTask { uavId:string; start:Position; goal:Position; earliestDepartureSeconds:number; waypoints:InspectionPoint[] }
export interface NoFlyZone { xM:number;yM:number;radiusM:number;minAltitudeM:number;maxAltitudeM:number }
export interface InspectionMission { name:string; tasks:InspectionTask[]; unassignedWaypoints?:InspectionPoint[]; layers:number[]; boundary:number[][]; options:Record<string,unknown>; warnings:string[]; noFlyZones?:NoFlyZone[]; riskZones?:NoFlyZone[]; sharedDepot?:Position; launchIntervalSeconds?:number }

export function inspectionPoints(mission:InspectionMission) {
  return mission.unassignedWaypoints??mission.tasks.flatMap(t=>t.waypoints)
}

export function inspectionCapacityError(pointCount:number,aircraftCount:number) {
  const capacity=Math.min(32,aircraftCount*8);
  if(pointCount>32)return '自动分配最多支持 32 个巡检点。';
  return pointCount>capacity?`${pointCount} 个巡检点至少需要 ${Math.ceil(pointCount/8)} 架无人机。`:'';
}

export function inspectionAssignmentError(mission:InspectionMission) {
  return inspectionCapacityError(inspectionPoints(mission).length,mission.tasks.length)
}

export function inspectionPlanningInput(mission:InspectionMission,automatic:boolean,tasks=mission.tasks) {
  if(!automatic&&!mission.unassignedWaypoints)return {tasks:mission.tasks}
  const error=inspectionCapacityError(inspectionPoints(mission).length,tasks.length)
  if(error)throw Error(error)
  return {tasks:tasks.map(task=>({...task,waypoints:[]})),unassignedWaypoints:inspectionPoints(mission)}
}

export function parseInspectionPoints(raw:unknown, document:SceneDocument):InspectionPoint[] {
  const source=raw as {coordinateSystem?:unknown;inspectionPoints?:unknown}|null;
  if(source?.coordinateSystem!=='LOCAL_ENU'||!Array.isArray(source.inspectionPoints))
    throw Error('巡检点文件须注明 coordinateSystem: LOCAL_ENU，并包含 inspectionPoints 数组。');
  if(!source.inspectionPoints.length||source.inspectionPoints.length>32)throw Error('文件需包含 1–32 个巡检点。');
  const b=document.bounds, ids=new Set<string>();
  return source.inspectionPoints.map((row:unknown)=>{
    if(!row||typeof row!=='object')throw Error('巡检点格式无效。');
    const {id,position,dwellSeconds=0}=row as {id?:unknown;position?:unknown;dwellSeconds?:unknown};
    if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(id)||ids.has(id))throw Error('巡检点编号无效或重复。');
    ids.add(id);
    if(!Array.isArray(position)||position.length!==3||![b.widthM,b.lengthM,b.maxAltitudeM].every((max,i)=>
      typeof position[i]==='number'&&Number.isFinite(position[i])&&position[i]>=(i===2?.1:0)&&position[i]<=max))
      throw Error(`${id} 坐标无效或超出当前区域，请使用当前区域的局部 X / Y / Z 米制坐标。`);
    if(typeof dwellSeconds!=='number'||!Number.isInteger(dwellSeconds)||dwellSeconds<0||dwellSeconds>120)
      throw Error(`${id} 停留时间须为 0–120 的整数秒。`);
    return {id,position:[position[0],position[1],position[2]],dwellSeconds};
  });
}

export function parseInspectionMission(raw:unknown, document:SceneDocument):InspectionMission {
  const m=(raw as any)?.mission;
  if(!m || m.mission_type!=='closed_loop_inspection')throw Error('请选择原 AirTwin 闭环巡检任务 JSON');
  const finite=(v:unknown,label:string,min:number,max:number):number=>{if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error(`${label}无效`);return v;};
  const count=finite(m.uav_count,'无人机数量',1,8);if(!Number.isInteger(count))throw Error('无人机数量必须为整数');
  const box=m.scene_reference?.scene_lonlat_bbox;
  if(!Array.isArray(box)||box.length!==4||box.some((v:unknown)=>typeof v!=='number'||!Number.isFinite(v))||box[2]<=box[0]||box[3]<=box[1])throw Error('缺少原场景经纬度范围，不能安全转换任务坐标');
  const b=document.bounds, oldScale=111320*Math.cos((box[1]+box[3])/2*Math.PI/180), newScale=111320*Math.cos(b.originLatitude*Math.PI/180);
  const xy=(p:any):number[]=>{if(!Array.isArray(p)||p.length<2)throw Error('无效任务坐标');const x=finite(p[0],'X',-1e7,1e7),y=finite(p[1],'Y',-1e7,1e7);return [(box[0]+x/oldScale-b.originLongitude)*newScale,(box[1]+y/111320-b.originLatitude)*111320];};
  const position=(p:any):Position=>{if(!Array.isArray(p)||p.length!==3)throw Error('任务坐标必须为 XYZ');const [x,y]=xy(p);if(x<0||y<0||x>b.widthM||y>b.lengthM)throw Error('任务点转换后超出当前区域，请选择匹配的建筑区域');return [x,y,finite(p[2],'高度',0,b.maxAltitudeM)];};
  if(!Array.isArray(m.depots)||![1,count].includes(m.depots.length))throw Error('基地数量必须为1或与无人机数量一致');
  const interval=finite(m.launch_interval_s??0,'起飞间隔',0,120);if(!Number.isInteger(interval))throw Error('起飞间隔必须为整数秒');
  const tasks:InspectionTask[]=Array.from({length:count},(_,i)=>({uavId:`UAV${i+1}`,start:position(m.depots[m.depots.length===1?0:i]),goal:position(m.depots[m.depots.length===1?0:i]),earliestDepartureSeconds:i*interval,waypoints:[]}));
  if(!Array.isArray(m.inspection_points)||!m.inspection_points.length||m.inspection_points.length>64)throw Error('巡检点数量需为1–64');
  if(m.inspection_points.some((p:unknown)=>!p||typeof p!=='object'||Array.isArray(p)))throw Error('巡检点必须是有效的对象');
  const unassigned=m.inspection_points.every((p:any)=>p.assigned_uav==null&&p.visit_order==null);
  if(!unassigned&&m.inspection_points.some((p:any)=>p.assigned_uav==null||p.visit_order==null))throw Error('请让所有巡检点都不填写所属无人机和巡检顺序，或为所有点完整填写这两项。');
  const pending:InspectionPoint[]=[];
  const ids=new Set<string>(), orders=new Set<string>();
  const rows=unassigned?m.inspection_points:[...m.inspection_points].sort((a,b)=>a.visit_order-b.visit_order);
  for(const p of rows) {
    if(typeof p.point_id!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(p.point_id)||ids.has(p.point_id))throw Error('巡检点编号无效或重复');
    ids.add(p.point_id);
    const dwell=finite(p.dwell_time_s??m.default_dwell_time_s??0,'停留时间',0,120);if(!Number.isInteger(dwell))throw Error('停留时间必须为整数秒');
    const point={id:p.point_id,position:position(p.position),dwellSeconds:dwell};
    if(unassigned)pending.push(point);
    else {
      const task=tasks.find(t=>t.uavId===p.assigned_uav);
      if(!task)throw Error('巡检点所属无人机无效');
      const order=finite(p.visit_order,'巡检顺序',1,64),key=`${task.uavId}/${order}`;if(!Number.isInteger(order)||orders.has(key))throw Error('巡检顺序必须为不重复的正整数');orders.add(key);
      task.waypoints.push(point);
    }
  }
  if(!unassigned&&tasks.some(t=>t.waypoints.length>8))throw Error('保留原分配时，每架无人机最多8个巡检点');
  const c=m.planning_config??{}, layers=[...new Set<number>([...(c.altitude_layers_m??[]),...tasks.flatMap(t=>[t.start[2],...t.waypoints.map(p=>p.position[2])]),...pending.map(p=>p.position[2])])].sort((a,b)=>a-b);
  if(layers.length>8)throw Error('高度层不能超过8层');layers.forEach(z=>finite(z,'高度层',.1,b.maxAltitudeM));
  const boundary=Array.isArray(m.operational_boundary)?m.operational_boundary.map(xy):[];
  if(boundary.length && (boundary.length<3||boundary.length>2000))throw Error('作业边界顶点数量无效');
  const options:Record<string,unknown>={presenceMode:'mission-active',centeredGrid:true};
  const mappings=[['xy_resolution_m','gridResolutionM',2,100],['sinr_forbidden_db','minSinrDb',-50,100],['horizontal_separation_m','horizontalSeparationM',.1,100],['vertical_separation_m','verticalSeparationM',.1,100],['max_cbs_nodes','maxCbsNodes',1,200]] as const;
  mappings.forEach(([from,to,min,max])=>{if(c[from]!==undefined)options[to]=finite(c[from],from,min,max);});
  const warnings=['已按原 AirTwin 经纬度投影转换到当前区域坐标；请核对地图点位。','共享基地采用分批出发、返航退出模式：只检查实际飞行时段的机间冲突，不模拟基地停机与真实起降。','目标建筑编号属于原数据，不用于当前建筑匹配。'];
  if(c.max_low_level_expansions!==undefined){options.maxLowLevelExpansions=Math.min(finite(c.max_low_level_expansions,'搜索次数',1,1e7),100000);if(c.max_low_level_expansions>100000)warnings.push('原搜索上限已调整为当前规划器支持的100000次。');}
  const unsupported=Object.keys(c).filter(k=>!mappings.some(x=>x[0]===k)&&!['altitude_layers_m','max_low_level_expansions'].includes(k));
  if(unsupported.length)warnings.push(`不直接迁移旧算法参数：${unsupported.join('、')}；通信模型采用所选无线图。`);
  if(m.no_fly_zones?.length)throw Error('该文件含禁飞区，请先转换为当前 noFlyZones 格式，不能忽略导入');
  const mission={name:String(m.scenario_name??'巡检任务'),tasks,layers,boundary,options,warnings,
    sharedDepot:m.depots.length===1?tasks[0].start:undefined,launchIntervalSeconds:interval,...(unassigned?{unassignedWaypoints:pending}:{})};
  if(unassigned&&pending.length>32)throw Error('自动分配最多支持 32 个巡检点。');
  return mission;
}
