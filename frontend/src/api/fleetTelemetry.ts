import { positionAt, speedAt, type Position, type Track } from './replay'
import { parseRadioResult } from './radioResultData'

export const fleetColors=['#8b5cf6','#b66800','#007e91','#228b55','#bf385b','#345e96','#805f38','#537758']
const EPS=1e-7

export function flightAt(track:Track,time:number) {
  const phase:'waiting'|'complete'|'flying'=time<track.timesSeconds[0]?'waiting':time>=track.timesSeconds.at(-1)!?'complete':'flying'
  const visits=(track as Track & {waypointVisits?:{id:string;arrivalSeconds:number;departureSeconds:number}[]}).waypointVisits
  const dwell=phase==='flying'&&visits?.find(v=>time>=v.arrivalSeconds&&time<v.departureSeconds)
  return {position:positionAt(track,time), speedMps:speedAt(track,time), phase:dwell?'inspection' as const:phase, waypoint:dwell?dwell.id:undefined}
}

export function replanSecond(time:number,step:number,end:number) {
  if(!Number.isFinite(time)||!Number.isFinite(step)||step<=0||!Number.isFinite(end))return null
  const last=Math.ceil(end/step-EPS)-1
  return last<1?null:Number((Math.min(last,Math.max(1,Math.floor(time/step+EPS)))*step).toFixed(7))
}

type Factors=number[]
type Scenario={model?:string;sectorActivityFactors?:Factors;sectorActivitySchedule?:{startSeconds:number;factors:Factors}[]}

export function makeFleetRadioSampler(source:unknown,scenario:Scenario|undefined) {
  const grid=parseRadioResult(source)
  if(!grid||(scenario?.model&&!['source-sinr','fixed-sector-activity-v1','scheduled-sector-activity-v1'].includes(scenario.model)))return null
  const metadata=source as {thermalNoisePowerW?:number;sectors?:unknown[]}
  const first=grid.layers[0],step=grid.gridResolutionM
  const xs=[...new Set(first.cellCenters.map(p=>p[0]))].sort((a,b)=>a-b)
  const ys=[...new Set(first.cellCenters.map(p=>p[1]))].sort((a,b)=>a-b)
  if(xs.length*ys.length!==first.cellCenters.length||grid.layers.some(l=>l.cellCenters.length!==first.cellCenters.length))return null
  if([xs,ys].some(axis=>axis.some((x,i)=>i>0&&Math.abs(x-axis[i-1]-step)>1e-4)))return null
  const xIndex=new Map(xs.map((x,i)=>[x,i])),yIndex=new Map(ys.map((y,i)=>[y,i]))
  const layers=[...grid.layers].sort((a,b)=>a.heightM-b.heightM).map(layer=>{
    const cells=new Int32Array(xs.length*ys.length).fill(-1)
    layer.cellCenters.forEach(([x,y],i)=>{
      const xi=xIndex.get(x),yi=yIndex.get(y)
      if(xi!==undefined&&yi!==undefined)cells[yi*xs.length+xi]=i
    })
    return {...layer,cells,power:(layer as typeof layer & {sectorPowerW?:number[][]}).sectorPowerW}
  })
  if(layers.some(l=>l.cells.includes(-1)))return null
  function axisIndices(axis:number[],value:number) {
    if(value<axis[0]-step/2-EPS||value>axis.at(-1)!+step/2+EPS)return []
    const slot=(value-(axis[0]-step/2))/step,edge=Math.round(slot)
    return Math.abs(slot-edge)<EPS&&edge>0&&edge<axis.length?[edge-1,edge]:[Math.max(0,Math.min(axis.length-1,Math.floor(slot)))]
  }
  function factorsAt(time:number):(Factors|undefined)[] {
    if(scenario?.model==='fixed-sector-activity-v1')return [scenario.sectorActivityFactors??[]]
    if(scenario?.model==='scheduled-sector-activity-v1'){
      const schedule=scenario.sectorActivitySchedule??[]
      let idx=schedule.length-1
      while(idx>=0&&schedule[idx].startSeconds>time+EPS)idx--
      if(idx<0)return [[]]
      return idx>0&&Math.abs(schedule[idx].startSeconds-time)<=EPS?[schedule[idx-1].factors,schedule[idx].factors]:[schedule[idx].factors]
    }
    return [undefined]
  }
  function dynamic(layer:typeof layers[number],cell:number,factors:Factors) {
    const noise=metadata.thermalNoisePowerW,power=layer.power
    if(!noise||noise<=0||!power||!factors.length||power.length!==factors.length||metadata.sectors?.length!==factors.length)return null
    let best=-1,strongest=0
    for(let i=0;i<factors.length;i++){
      const p=power[i]?.[cell],f=factors[i]
      if(!Number.isFinite(p)||p<0||!Number.isFinite(f)||f<0||f>1)return null
      if(f>0&&p>strongest){best=i;strongest=p}
    }
    if(best<0)return null
    const interference=factors.reduce((sum,f,i)=>i===best?sum:sum+f*power[i][cell],0)
    return {rss:10*Math.log10(strongest)+30,sinr:10*(Math.log10(strongest)-Math.log10(noise+interference))}
  }
  return ([x,y,z]:Position,time:number)=>{
    const ix=axisIndices(xs,x),iy=axisIndices(ys,y)
    const exact=layers.find(l=>Math.abs(l.heightM-z)<EPS)
    const upper=layers.findIndex(l=>l.heightM>z)
    const band=exact?[exact]:upper>0?layers.slice(upper-1,upper+1):[]
    if(!ix.length||!iy.length||!band.length)return null
    const scenarios=factorsAt(time)
    let sinr=Infinity,rss=Infinity
    for(const l of band)for(const j of iy)for(const i of ix){
      const cell=l.cells[j*xs.length+i]
      if(cell<0)return null
      for(const factors of scenarios){
        const value=factors?dynamic(l,cell,factors):{sinr:l.sinrDb[cell],rss:l.rssDbm[cell]}
        if(value?.sinr==null)return null
        sinr=Math.min(sinr,value.sinr);rss=Math.min(rss,value.rss??Infinity)
        if(value.rss==null)rss=-Infinity
      }
    }
    return {sinr,rss:Number.isFinite(rss)?rss:null}
  }
}
