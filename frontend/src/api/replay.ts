export type Position = [number,number,number]
export interface Track { uavId:string; points:Position[]; timesSeconds:number[] }
export function tracksFrom(value:unknown): Track[] {
  if (!value || typeof value!=='object' || !('paths' in value) || !Array.isArray(value.paths) || value.paths.length>8) return []
  const ids=new Set<string>()
  for (const p of value.paths as unknown[]) {
    if(!p || typeof p!=='object')return []
    const t=p as Partial<Track>
    if(typeof t.uavId!=='string' || ids.has(t.uavId) || !Array.isArray(t.points) || !t.points.length || t.points.length>10000 || !Array.isArray(t.timesSeconds) || t.timesSeconds.length!==t.points.length)return []
    ids.add(t.uavId)
    if(t.points.some(p=>!Array.isArray(p)||p.length!==3||p.some(v=>typeof v!=='number'||!Number.isFinite(v))))return []
    const times=t.timesSeconds
    if(times.some((v,i)=>typeof v!=='number'||!Number.isFinite(v)||v<0||(i>0&&v<=times[i-1])))return []
  }
  return value.paths as Track[]
}
// First sample strictly after time. At a waypoint use the outgoing segment.
function nextSample(times:number[],time:number) {
  let low=0,high=times.length
  while(low<high) {
    const mid=Math.floor((low+high)/2)
    if(times[mid]<=time)low=mid+1
    else high=mid
  }
  return low
}

export function positionAt(track:Track,time:number):Position {
  const times=track.timesSeconds,points=track.points
  const i=nextSample(times,time)
  if(i===0)return points[0]
  if(i===times.length)return points[i-1]
  const fraction=(time-times[i-1])/(times[i]-times[i-1])
  return points[i].map((v,k)=>points[i-1][k]+fraction*(v-points[i-1][k])) as Position
}

/** Three-dimensional speed along the simulated segment, independent of playback rate. */
export function speedAt(track:Track,time:number) {
  const i=nextSample(track.timesSeconds,time)
  if(i===0||i===track.timesSeconds.length)return 0
  const [x0,y0,z0]=track.points[i-1],[x1,y1,z1]=track.points[i]
  return Math.hypot(x1-x0,y1-y0,z1-z0)/(track.timesSeconds[i]-track.timesSeconds[i-1])
}

export function isTrackActive(track:Track,time:number) {
  return time>=track.timesSeconds[0] && time<=track.timesSeconds[track.timesSeconds.length-1]
}

export function waypointVisitTiming(track:Track|undefined,id:string) {
  const visits=(track as (Track & {waypointVisits?:unknown})|undefined)?.waypointVisits
  if(!Array.isArray(visits))return undefined
  const visit=visits.find(v=>v?.id===id)
  if(!visit||!Number.isFinite(visit.arrivalSeconds)||!Number.isFinite(visit.departureSeconds)||
     visit.arrivalSeconds<0||visit.departureSeconds<visit.arrivalSeconds)return undefined
  return {arrival:visit.arrivalSeconds as number,departure:visit.departureSeconds as number}
}

/** Parked aircraft at the same depot share one visual, without moving coordinates. */
export function groupAircraft(aircraft:{id:string;position:Position;active:boolean}[]) {
  const groups=new Map<string,{id:string;count:number;active:boolean}>()
  for(const item of aircraft) {
    const key=item.position.map(v=>Math.round(v*1000)).join(',')
    const group=groups.get(key)
    if(!group) groups.set(key,{id:item.id,count:1,active:item.active})
    else {
      group.count++
      if(item.active&&!group.active) { group.id=item.id;group.active=true }
    }
  }
  return new Map([...groups.values()].map(group=>[group.id,group.count]))
}

export function aircraftVisualScale(depth:number,viewportHeight:number,fovDegrees:number,targetPixels=40) {
  const heightAtDepth=2*Math.max(.1,depth)*Math.tan(fovDegrees*Math.PI/360)
  return Math.min(240,Math.max(5,heightAtDepth*targetPixels/Math.max(1,viewportHeight)))
}
