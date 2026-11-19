import * as archiveLibrary from 'three/addons/libs/fflate.module.js'
import {regionFrame,type GeographicBounds} from './cityMapRegion.ts'

export interface CityRegionChoice { id:string; name:string }
export interface CityMapInfo { name:string; regions:CityRegionChoice[]; extent:GeographicBounds }
export const CITY_MAP_UPLOAD_BYTES=350_000_000;
export interface CityTileManifest {
  version:number
  mapName?:string
  overview_url?:string
  origin_wgs84:[number,number]
  meters_per_longitude_degree:number
  meters_per_latitude_degree:number
  tiles:Array<{id:string;bounds_m:[number,number,number,number]}>
}
export interface CityMap {
  name:string
  manifest:CityTileManifest
  region:(id:string,signal?:AbortSignal)=>Uint8Array|Promise<Uint8Array>
  tile:(id:string,signal?:AbortSignal)=>ArrayBuffer|undefined|Promise<ArrayBuffer|undefined>
  overview?:(signal:AbortSignal)=>Promise<ArrayBuffer>
  indexed?:boolean
}

// The ZIP implementation is bundled by Three.js. Bound the advertised
// decompressed sizes before allocating any files.
const {unzipSync}=archiveLibrary as unknown as {
  unzipSync(data:Uint8Array,opts:{filter:(entry:{name:string;originalSize:number})=>boolean}):Record<string,Uint8Array>
}
export function readCityMapArchive(bytes:ArrayBuffer):CityMap {
  if(bytes.byteLength>5_000_000) throw new Error('城市地图包超过 5 MB')
  let expanded=0,count=0
  const seen=new Set<string>()
  const files=unzipSync(new Uint8Array(bytes),{filter:({name,originalSize})=>{
    if(++count>120||seen.has(name))throw new Error('城市地图包条目过多或路径重复')
    seen.add(name)
    if((name==='tiles/'||name==='regions/')&&originalSize===0)return false
    const max=name==='manifest.json'||name==='NOTICE.md'?64_000:
      /^tiles\/[0-9]{1,6}_[0-9]{1,6}\.bin$/.test(name)?2_000_000:
      /^regions\/[a-z0-9_-]{1,40}\.geojson$/.test(name)?5_000_000:0
    if(originalSize<=0||originalSize>max||(expanded+=originalSize)>30_000_000)
      throw new Error('城市地图包含非法文件或超过展开大小限制')
    return true
  }})
  const metadata=files['manifest.json']
  if(!metadata)throw new Error('城市地图包缺少清单')
  const manifest=JSON.parse(new TextDecoder().decode(metadata))
  if(manifest?.format!=='airtwin-city-map-v1'||manifest.version!==2||!Array.isArray(manifest.tiles))
    throw new Error('城市地图包清单格式不受支持')
  return {name:typeof manifest.mapName==='string'?manifest.mapName:'城市地图',manifest,region(id){
    const geometry=files[`regions/${id}.geojson`]
    if(!geometry)throw new Error('城市地图包未包含所选区域的建筑几何')
    return geometry
  },tile(id){
    // Mesh assembly projects the positions in-place; keep the cached archive immutable.
    return files[`tiles/${id}.bin`]?.slice().buffer
  }}
}

export function cityMapOverviewBounds(manifest:CityTileManifest) {
  let west=Infinity,south=Infinity,east=-Infinity,north=-Infinity
  for(const {bounds_m:[x0,y0,x1,y1]} of manifest.tiles) {
    west=Math.min(west,x0);south=Math.min(south,y0);east=Math.max(east,x1);north=Math.max(north,y1)
  }
  const sx=manifest.meters_per_longitude_degree,sy=manifest.meters_per_latitude_degree
  const [x,y]=manifest.origin_wgs84
  const {originLongitude,originLatitude,widthM,lengthM}=regionFrame({west:x+west/sx,south:y+south/sy,east:x+east/sx,north:y+north/sy})
  if(![originLongitude,originLatitude,widthM,lengthM].every(Number.isFinite)||widthM<=0||lengthM<=0)
    throw Error('城市地图范围无效')
  return {originLongitude,originLatitude,widthM,lengthM,maxAltitudeM:500}
}
