import type { SceneDocument, SceneSector } from './buildingGeometry'
import { pid, spring } from './spring'

export type SceneSnapshot = {id:string;version:number;current_version:number;document:SceneDocument}
export type StationPositionField = 'xM'|'yM'|'heightM'
export type SectorEditField = 'azimuthDeg'|'mechanicalTiltDeg'|'electricalTiltDeg'
export type StationEdits = Array<Record<StationPositionField,string> & {sectors:Array<Record<SectorEditField,string>>}>
export type StationGroundPoint = {xM:number;yM:number}
export type StationDraftMarker = StationGroundPoint & {heightM:number;id:string}
export type StationMapAction = {kind:'add';point:StationGroundPoint}|{kind:'select';id:string}

export function stationAt(document:SceneDocument, point:StationGroundPoint, preferredId?:string, reservedIds:readonly string[]=[]):SceneDocument['baseStations'][number] {
  if(document.baseStations.length>=500)throw Error('每个区域最多可保存 500 个基站。')
  const existing=new Set(document.baseStations.map(station=>station.id.toLowerCase()))
  const reserved=new Set(reservedIds.map(id=>id.toLowerCase()))
  let number=1
  while(existing.has(`bs${number}`)||reserved.has(`bs${number}`))number++
  const id=preferredId&&!existing.has(preferredId.toLowerCase())?preferredId:`BS${number}`
  // A radio scene must share frequency, bandwidth, pattern and port count.
  // Keep those settings compatible with locally configured stations.
  const reference=document.baseStations[0]?.sectors[0]
  const sector:SceneSector={
    id:'S1',pattern:reference?.pattern??'SECTOR',
    azimuthDeg:0,mechanicalTiltDeg:0,electricalTiltDeg:0,
    txPowerDbm:reference?.txPowerDbm??43,antennaGainDbi:reference?.antennaGainDbi??17,
    frequencyMhz:reference?.frequencyMhz??3500,bandwidthMhz:reference?.bandwidthMhz??100,txPorts:reference?.txPorts??8,
  }
  const coordinate=(value:number,max:number)=>Math.max(0,Math.min(max,Math.round(value*1000)/1000))
  return {id,name:id,xM:coordinate(point.xM,document.bounds.widthM),yM:coordinate(point.yM,document.bounds.lengthM),
    heightM:Math.min(30,document.bounds.maxAltitudeM),sectors:[sector]}
}

export function stationEdits(document:SceneDocument):StationEdits {
  return document.baseStations.map(station=>({
    xM:String(station.xM),
    yM:String(station.yM),
    heightM:String(station.heightM),
    sectors:station.sectors.map(sector=>({
      azimuthDeg:String(sector.azimuthDeg),
      mechanicalTiltDeg:String(sector.mechanicalTiltDeg),
      electricalTiltDeg:String(sector.electricalTiltDeg),
    })),
  }))
}

function numberInRange(raw:string, min:number, max:number, label:string, excludeMax=false) {
  const value=Number(raw)
  if(!raw.trim()||!Number.isFinite(value)||value<min||(excludeMax?value>=max:value>max))
    throw new Error(`${label}须在 ${min} 至 ${max}${excludeMax?'（不含）':''}之间。`)
  return value
}

export function stationDraftMarker(document:SceneDocument, edits:StationEdits, id:string):StationDraftMarker|null {
  const index=document.baseStations.findIndex(station=>station.id===id), input=edits[index]
  if(!input)return null
  try{
    return {id,xM:numberInRange(input.xM,0,document.bounds.widthM,'X'),
      yM:numberInRange(input.yM,0,document.bounds.lengthM,'Y'),heightM:numberInRange(input.heightM,0,document.bounds.maxAltitudeM,'Z')}
  }catch{return null}
}

export function applyStationEdits(document:SceneDocument, edits:StationEdits) {
  let changed=false
  const baseStations=document.baseStations.map((station,index)=>{
    const edit=edits[index], label=station.name||station.id
    const xM=numberInRange(edit.xM,0,document.bounds.widthM,`${label} X 坐标（m）`)
    const yM=numberInRange(edit.yM,0,document.bounds.lengthM,`${label} Y 坐标（m）`)
    const heightM=numberInRange(edit.heightM,0,document.bounds.maxAltitudeM,`${label} 高度（m）`)
    if(xM!==station.xM||yM!==station.yM||heightM!==station.heightM)changed=true
    const sectors=station.sectors.map((sector,i):SceneSector=>{
      if(sector.pattern==='OMNI')return sector
      const raw=edit.sectors[i], prefix=`${label} / 扇区 ${sector.id}`
      const azimuthDeg=numberInRange(raw.azimuthDeg,0,360,`${prefix} 方位角`,true)
      const mechanicalTiltDeg=numberInRange(raw.mechanicalTiltDeg,-90,90,`${prefix} 机械下倾角`)
      const electricalTiltDeg=numberInRange(raw.electricalTiltDeg,-90,90,`${prefix} 电子下倾角`)
      if(sector.txPorts===1&&electricalTiltDeg!==0)throw new Error(`${prefix} 为单阵元，电子下倾角须为 0°。`)
      if(Math.abs(mechanicalTiltDeg+electricalTiltDeg)>90)throw new Error(`${prefix} 总下倾角须在 −90° 至 90° 之间。`)
      if(azimuthDeg!==sector.azimuthDeg||mechanicalTiltDeg!==sector.mechanicalTiltDeg||electricalTiltDeg!==sector.electricalTiltDeg)changed=true
      return {...sector,azimuthDeg,mechanicalTiltDeg,electricalTiltDeg}
    })
    return {...station,xM,yM,heightM,sectors}
  })
  return {changed,document:{...document,baseStations}}
}

export function saveStationEdits(project:string, id:string, expectedVersion:number, document:SceneDocument) {
  return spring<SceneSnapshot>(`${pid(project)}/scenes/${encodeURIComponent(id)}`, {
    method:'PUT',body:JSON.stringify({expectedVersion,document}),
  })
}
