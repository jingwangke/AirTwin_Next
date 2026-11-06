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
export function positionAt(track:Track,time:number):Position {
  const times=track.timesSeconds,points=track.points
  if(time<=times[0])return points[0]
  for(let i=1;i<times.length;i++)if(time<times[i]) {
    const fraction=(time-times[i-1])/(times[i]-times[i-1])
    return points[i].map((v,k)=>points[i-1][k]+fraction*(v-points[i-1][k])) as Position
  }
  return points[points.length-1]
}
