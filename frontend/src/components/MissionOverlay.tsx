import { computed, defineComponent, onMounted, shallowRef, watch } from 'vue';
import { GitBranch, Pause, Play, RotateCcw } from 'lucide-vue-next';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { watchLifecycle } from '../composables/lifecycle';
import type { SceneRuntime } from './RadioOverlay';
import type { InspectionMission } from '../api/inspectionMission';
import { aircraftVisualScale, groupAircraft, isTrackActive, positionAt, tracksFrom, waypointVisitTiming, type Position } from '../api/replay';
import { fleetColors as colors } from '../api/fleetTelemetry';
import type { MapLabel } from './scene/MapLabels';

function disposeObject(root:THREE.Object3D) {
  const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>();
  root.traverse(o=>{
    const mesh=o as THREE.Mesh;
    if(mesh.geometry)geometries.add(mesh.geometry);
    if(mesh.material)(Array.isArray(mesh.material)?mesh.material:[mesh.material]).forEach(m=>{
      materials.add(m);
      Object.values(m).forEach(v=>{if(v instanceof THREE.Texture)textures.add(v);});
    });
  });
  geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());
}

/** Recognisable quadcopter while the original GLB is loading, or if it fails. */
function fallbackDrone(color:string) {
  const fallback=new THREE.Group();
  const body=new THREE.MeshBasicMaterial({color}), arm=new THREE.MeshBasicMaterial({color:0x263b45});
  fallback.add(new THREE.Mesh(new THREE.BoxGeometry(.31,.27,.1),body));
  for(const heading of [-Math.PI/4,Math.PI/4]) {
    const beam=new THREE.Mesh(new THREE.BoxGeometry(.96,.055,.045),arm);
    beam.rotation.z=heading;fallback.add(beam);
  }
  for(const x of [-.32,.32]) for(const y of [-.32,.32]) {
    const ring=new THREE.Mesh(new THREE.RingGeometry(.108,.15,20),new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide}));
    ring.position.set(x,y,.04);fallback.add(ring);
  }
  return fallback;
}

export interface WaypointDetail {
  id:string; uavId?:string; position:Position; dwellSeconds:number;
  timing?:{arrival:number;departure:number};
}
export const MissionOverlay=defineComponent((props:{runtime:SceneRuntime|null;mapLabels:Set<MapLabel>;mission?:InspectionMission|null;result?:unknown;focusedId?:string;trackLiftM?:number;onTime?:(time:number)=>void;onReplan?:(time:number)=>void;onWaypoint?:(point:WaypointDetail)=>void})=>{
  const time=shallowRef(0),playing=shallowRef(false),speed=shallowRef(1);
  const focus=computed(()=>props.focusedId??'');
  const showPoints=shallowRef(true),error=shallowRef('');
  const tracks=computed(()=>tracksFrom(props.result));
  const end=computed(()=>Math.max(0,...tracks.value.map(t=>t.timesSeconds.at(-1)!)));
  const ids=computed(()=>tracks.value.length?tracks.value.map(t=>t.uavId):props.mission?.tasks.map(t=>t.uavId)??[]);
  const hasWaypoints=computed(()=>Boolean(props.mission?.unassignedWaypoints?.length||props.mission?.tasks.some(t=>t.waypoints.length>0)));
  watch(()=>props.result,()=>{time.value=0;playing.value=false;});
  onMounted(()=>props.onTime?.(time.value));
  watch(()=>props.onTime,report=>report?.(time.value));
  watch(showPoints,()=>props.runtime?.invalidate());
  let lastPublish=-Infinity;
  watch([time,playing],()=>{
    const now=performance.now();
    if(!playing.value||now-lastPublish>=80){lastPublish=now;props.onTime?.(time.value);}
  });
  watchLifecycle(()=>{
    const rt=props.runtime,host=rt?.canvas.parentElement;
    if(!rt||!host)return;
    const group=new THREE.Group();rt.scene.add(group);
    // Only route graphics move; zones, telemetry, and mission coordinates stay in place.
    const flightGroup=new THREE.Group();group.add(flightGroup);
    const byId=new Map(tracks.value.map(t=>[t.uavId,t]));
    const tasks=props.mission?.tasks??[];
    const taskById=new Map(tasks.map(t=>[t.uavId,t]));
    const paths:{material:THREE.LineBasicMaterial;id:string}[]=[], markers:{object:THREE.Object3D;id:string}[]=[];
    const labels:MapLabel[]=[];
    const hitTargets=new Map<THREE.Object3D,WaypointDetail>();
    let disposed=false,frame=0,last=performance.now(),previousTime=-1,previousFocus:string|undefined;
    error.value='';
    const label=(object:THREE.Object3D,value:string,color:string,priority:number,point?:WaypointDetail)=>{
      const el=point?document.createElement('button'):document.createElement('div');
      if(point&&el instanceof HTMLButtonElement){
        el.type='button';el.setAttribute('aria-label',`查看巡检点 ${point.id} · ${point.uavId??'待分配'}`);
        el.title=`${point.id} · ${point.uavId??'待分配'}\nX / Y / H：${point.position.map(v=>v.toFixed(1)).join(' / ')} m`;
        el.onclick=()=>props.onWaypoint?.(point);
      }
      if(priority===3)el.title=`无人机 ${value} · 详细位置与链路见机队监控`;
      el.className=priority===3?'mission-label mission-label--aircraft':point?'mission-label mission-label--point':'mission-label';
      el.textContent=value;el.style.setProperty('--mission-label-color',color);
      const entry={element:el,object,priority,offsetY:priority===3?30:9,enabled:()=>!point||showPoints.value};
      el.hidden=true;host.appendChild(el);labels.push(entry);props.mapLabels.add(entry);
      return el;
    };
    const marker=(p:number[],text:string,color:string,point?:WaypointDetail)=>{
      const object=new THREE.Group();object.position.set(p[0],p[1],p[2]);
      const material=new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide});
      object.add(new THREE.Mesh(new THREE.RingGeometry(4.5,6.5,24),material));
      const dot=new THREE.Mesh(new THREE.CircleGeometry(1.8,16),material);
      dot.position.z=.1;object.add(dot);
      const ticks=[[-4.2,0],[-2.6,0],[2.6,0],[4.2,0],[0,-4.2],[0,-2.6],[0,2.6],[0,4.2]].map(([x,y])=>new THREE.Vector3(x,y,.2));
      object.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ticks),new THREE.LineBasicMaterial({color})));
      if(point){
        const hit=new THREE.Mesh(new THREE.CircleGeometry(8,20),new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
        hit.layers.set(1); // Raycast only; the map camera renders layer 0.
        object.add(hit);hitTargets.set(hit,point);
      }
      flightGroup.add(object);markers.push({object,id:point?.uavId??''});
      label(object,text,color,point?1:2,point);
    };
    tasks.forEach(t=>t.waypoints.forEach(p=>marker(p.position,p.id,'#9a5916',{...p,uavId:t.uavId,timing:waypointVisitTiming(byId.get(t.uavId),p.id)})));
    props.mission?.unassignedWaypoints?.forEach(p=>marker(p.position,p.id,'#9a5916',p));
    const ray=new THREE.Raycaster();ray.layers.set(1);
    const pickable=[...hitTargets.keys()];
    let down:{id:number;x:number;y:number}|undefined;
    const onDown=(e:PointerEvent)=>{down=e.isPrimary&&e.button===0?{id:e.pointerId,x:e.clientX,y:e.clientY}:undefined;};
    const cancelPick=()=>{down=undefined;};
    const onMove=(e:PointerEvent)=>{if(down?.id===e.pointerId&&Math.hypot(e.clientX-down.x,e.clientY-down.y)>5)cancelPick();};
    const onUp=(e:PointerEvent)=>{
      onMove(e);
      if(down?.id!==e.pointerId)return;
      cancelPick();
      const rect=rt.canvas.getBoundingClientRect();
      if(!rect.width||!rect.height)return;
      flightGroup.updateWorldMatrix(true,true);
      ray.setFromCamera(new THREE.Vector2((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2),rt.camera);
      const hit=ray.intersectObjects(pickable,false)[0];
      if(hit)props.onWaypoint?.(hitTargets.get(hit.object)!);
    };
    if(pickable.length){
      rt.canvas.addEventListener('pointerdown',onDown);rt.canvas.addEventListener('pointermove',onMove);
      rt.canvas.addEventListener('pointerup',onUp);rt.canvas.addEventListener('pointercancel',cancelPick);
    }
    const zones=[{items:props.mission?.noFlyZones,color:0xe94b55,text:'#a32835',name:'NFZ'},
                 {items:props.mission?.riskZones,color:0xf59e0b,text:'#9a5916',name:'风险区 '}];
    zones.forEach(layer=>layer.items?.forEach((z,i)=>{
      if(Object.values(z).some(v=>!Number.isFinite(v))||z.radiusM<=0||z.maxAltitudeM<=z.minAltitudeM)return;
      const geometry=new THREE.CylinderGeometry(z.radiusM,z.radiusM,z.maxAltitudeM-z.minAltitudeM,48,1,true);
      const cylinder=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({color:layer.color,transparent:true,opacity:.18,side:THREE.DoubleSide,depthWrite:false}));
      cylinder.rotation.x=Math.PI/2;cylinder.position.set(z.xM,z.yM,(z.minAltitudeM+z.maxAltitudeM)/2);
      cylinder.add(new THREE.LineSegments(new THREE.EdgesGeometry(geometry),new THREE.LineBasicMaterial({color:layer.color})));
      group.add(cylinder);label(cylinder,`${layer.name}${i+1}`,layer.text,2);
    }));
    const depots=new Set<string>();
    tasks.forEach(t=>{const key=t.start.join(',');if(!depots.has(key)){depots.add(key);marker(t.start,'基地','#32664b');}});
    const boundary=props.mission?.boundary;
    if(boundary&&boundary.length>=3){
      const points=boundary.map(([x,y])=>new THREE.Vector3(x,y,.5));
      if(!points[0].equals(points.at(-1)!))points.push(points[0]);
      const geometry=new LineGeometry().setFromPoints(points);
      // Both strokes read building depth, but neither writes depth for the other.
      const casing=new Line2(geometry,new LineMaterial({color:0xe2edea,linewidth:4.5,worldUnits:false,transparent:true,depthTest:true,depthWrite:false}));
      const stroke=new Line2(geometry,new LineMaterial({color:0x285e63,linewidth:2.5,worldUnits:false,transparent:true,depthTest:true,depthWrite:false}));
      casing.renderOrder=-2;stroke.renderOrder=-1;
      group.add(casing,stroke);
    }
    tracks.value.forEach((track,i)=>{
      const material=new THREE.LineBasicMaterial({color:colors[i],transparent:true,depthWrite:false});
      const object=new THREE.Line(new THREE.BufferGeometry().setFromPoints(track.points.map(p=>new THREE.Vector3(...p))),material);
      flightGroup.add(object);paths.push({material,id:track.uavId});
    });
    const drones=ids.value.map((id,i)=>{
      const root=new THREE.Group(),visual=new THREE.Group(),fallback=fallbackDrone(colors[i]);
      visual.add(fallback);root.add(visual);flightGroup.add(root);
      return {id,root,visual,fallback,label:label(visual,id,colors[i],3),rotors:[] as THREE.Object3D[],halfHeight:.05};
    });
    if(drones.length)new GLTFLoader().load(`${import.meta.env.BASE_URL}models/uav/drone.glb`,gltf=>{
      if(disposed){disposeObject(gltf.scene);return;}
      const box=new THREE.Box3().setFromObject(gltf.scene),size=box.getSize(new THREE.Vector3());
      const maxDimension=Math.max(size.x,size.y,size.z);
      if(!Number.isFinite(maxDimension)||maxDimension<=0){disposeObject(gltf.scene);error.value='无人机模型不可用，已使用简化图标。';return;}
      const scale=1/maxDimension,center=box.getCenter(new THREE.Vector3());
      drones.forEach(d=>{
        const model=gltf.scene.clone(true),heading=new THREE.Group(),up=new THREE.Group();
        model.scale.setScalar(scale);model.position.copy(center).multiplyScalar(-scale);
        heading.rotation.z=Math.PI/2;up.rotation.x=Math.PI/2;up.add(model);heading.add(up);
        d.visual.add(heading);d.fallback.visible=false;d.halfHeight=size.y*scale/2;
        model.traverse(o=>{if(/propeller|rotor|blade|fan/i.test(o.name))d.rotors.push(o);});
      });
      rt.invalidate();
    },undefined,()=>{if(!disposed)error.value='无人机模型未加载，已使用简化图标。';});
    const position=new THREE.Vector3();
    const draw=()=>{
      frame=requestAnimationFrame(draw);
      const now=performance.now(),dt=Math.min((now-last)/1000,.2);last=now;
      if(playing.value){
        time.value=Math.min(end.value,time.value+dt*speed.value);
        if(time.value>=end.value)playing.value=false;
      }
      const liftM=props.trackLiftM??0;
      let dirty=previousTime!==time.value||previousFocus!==focus.value||playing.value||flightGroup.position.z!==liftM;
      flightGroup.position.z=liftM;
      previousTime=time.value;previousFocus=focus.value;
      const visible=drones.filter(d=>!focus.value||d.id===focus.value).map(d=>{
        const track=byId.get(d.id),position=track?positionAt(track,time.value):taskById.get(d.id)!.start;
        return {id:d.id,position,active:track?isTrackActive(track,time.value):false};
      });
      const displayed=groupAircraft(visible);
      paths.forEach(p=>{p.material.opacity=!focus.value||p.id===focus.value?1:.2;});
      const fov=rt.camera instanceof THREE.PerspectiveCamera?rt.camera.fov:45;
      const height=rt.canvas.clientHeight;
      markers.forEach(({object,id})=>{
        if(!id)return;
        position.copy(object.position);position.z+=liftM;position.applyMatrix4(rt.camera.matrixWorldInverse);
        const scale=Math.max(1,aircraftVisualScale(-position.z,height,fov,11)/13);
        if(Math.abs(object.scale.x-scale)>.001){
          object.scale.setScalar(scale);
          dirty=true;
        }
      });
      drones.forEach(d=>{
        const count=displayed.get(d.id);
        d.root.visible=Boolean(count);d.visual.visible=Boolean(count);
        if(!count)return;
        const item=visible.find(item=>item.id===d.id)!;
        d.root.position.set(...item.position);
        const track=byId.get(d.id);
        if(track){
          const headingTime=Math.min(track.timesSeconds.at(-1)!-.01,Math.max(track.timesSeconds[0],time.value));
          const p=positionAt(track,headingTime),q=positionAt(track,headingTime+.15);
          if(Math.hypot(q[0]-p[0],q[1]-p[1])>.001)d.root.rotation.z=Math.atan2(q[1]-p[1],q[0]-p[0]);
        }
        const displayZ=d.root.position.z+liftM;
        position.copy(d.root.position);position.z=displayZ;position.applyMatrix4(rt.camera.matrixWorldInverse);
        const scale=aircraftVisualScale(-position.z,height,fov);
        const lift=Math.max(0,scale*d.halfHeight+.4-displayZ);
        if(Math.abs(d.visual.scale.x-scale)>.001||Math.abs(d.visual.position.z-lift)>.001)dirty=true;
        d.visual.scale.setScalar(scale);d.visual.position.z=lift;
        if(playing.value&&item.active)d.rotors.forEach((o,i)=>o.rotation.y+=dt*32*(i%2?-1:1));
        const title=count>1?`${d.id} +${count-1}`:d.id;
        if(d.label.textContent!==title)d.label.textContent=title;
      });
      if(dirty)rt.invalidate();
    };
    draw();rt.invalidate();
    return()=>{
      disposed=true;cancelAnimationFrame(frame);
      rt.canvas.removeEventListener('pointerdown',onDown);rt.canvas.removeEventListener('pointermove',onMove);
      rt.canvas.removeEventListener('pointerup',onUp);rt.canvas.removeEventListener('pointercancel',cancelPick);
      labels.forEach(l=>{props.mapLabels.delete(l);l.element.remove();});rt.scene.remove(group);disposeObject(group);rt.invalidate();
    };
  },()=>[props.runtime,props.mission,tracks.value]);
  return()=>ids.value.length>0&&(end.value>0||hasWaypoints.value||error.value)&&<div class={['mission-replay',end.value>0&&'mission-replay--console']} aria-label="航线显示与回放">
    {end.value>0&&<>
      <div class="mission-replay-head"><strong>航线回放</strong><span><i class={playing.value?'playing':''}/>{playing.value?'播放中':time.value>=end.value?'播放完成':'已暂停'}</span></div>
      <div class="mission-transport">
      <button type="button" class="btn secondary mission-play" onClick={()=>{if(time.value>=end.value)time.value=0;playing.value=!playing.value;}}>
        {playing.value?<Pause size={14}/>:<Play size={14}/>} {playing.value?'暂停':'播放'}
      </button>
      <button type="button" class="btn secondary mission-reset" title="回到起点" aria-label="回到起点" onClick={()=>{playing.value=false;time.value=0;}}><RotateCcw size={14}/></button>
      <input aria-label="三维轨迹时间" type="range" min="0" max={end.value} step=".1" value={time.value} onInput={(e:Event)=>{playing.value=false;time.value=Number((e.target as HTMLInputElement).value);}}/>
      <span class="mission-clock"><b>{time.value.toFixed(1)}</b> / {end.value.toFixed(1)} s</span>
      </div>
    </>}
    {(end.value>0||hasWaypoints.value)&&<div class="mission-replay-actions">
      {end.value>0&&<select aria-label="回放倍速" value={speed.value} onChange={(e:Event)=>{speed.value=Number((e.target as HTMLSelectElement).value);}}>{[1,2,4,8].map(n=><option value={n}>{n}×</option>)}</select>}
      {hasWaypoints.value&&<button type="button" class="btn secondary mission-points" aria-pressed={showPoints.value} onClick={()=>{showPoints.value=!showPoints.value;}}>点位编号</button>}
      {end.value>0&&props.onReplan&&<button type="button" class="btn secondary mission-replan-trigger" onClick={()=>{playing.value=false;props.onReplan?.(time.value);}}><GitBranch size={14}/> 航线重规划</button>}
    </div>}
    {error.value&&<small class="mission-model-warning" role="status">{error.value}</small>}
  </div>;
},{props:['runtime','mapLabels','mission','result','focusedId','trackLiftM','onTime','onReplan','onWaypoint']});
