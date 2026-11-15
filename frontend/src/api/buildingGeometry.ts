export interface SceneSector {
  id:string
  pattern:'OMNI'|'SECTOR'
  azimuthDeg:number
  mechanicalTiltDeg:number
  electricalTiltDeg:number
  txPowerDbm:number
  antennaGainDbi:number
  frequencyMhz:number
  bandwidthMhz:number
  txPorts:number
}
export interface SceneDocument {
  name:string
  description?:string|null
  bounds:{originLongitude:number;originLatitude:number;widthM:number;lengthM:number;maxAltitudeM:number}
  buildingAssetId?:string|null
  cityMapRegion?:string|null
  geometrySettings?:{inputCoordinates:string;heightField:string}|null
  baseStations:Array<{id:string;name:string;xM:number;yM:number;heightM:number;sectors:SceneSector[]}>
}
export interface Building {height:number;rings:[number,number][][]}
// Same local equirectangular projection and height field contract as compute/engine.py.
export function buildingGeometry(payload:unknown,document:SceneDocument):Building[] {
  const data=payload as {type?:string;features?:unknown[];crs?:unknown}
  if(!data||data.type!=='FeatureCollection'||!Array.isArray(data.features))throw new Error('建筑文件不是 GeoJSON FeatureCollection')
  if(data.features.length>10000)throw new Error('建筑数量超过 10,000 栋显示限制')
  const mode=document.geometrySettings?.inputCoordinates??'WGS84',field=document.geometrySettings?.heightField??'height_m'
  if(!['WGS84','LOCAL_ENU'].includes(mode))throw new Error('不支持的建筑坐标系统')
  if(data.crs){const crs=data.crs as {type?:string;properties?:{name?:string}};if(mode!=='WGS84'||crs.type!=='name'||crs.properties?.name!=='urn:ogc:def:crs:OGC:1.3:CRS84')throw new Error('建筑 CRS 与场景不一致')}
  const b=document.bounds,scale=111320*Math.cos(b.originLatitude*Math.PI/180)
  let vertices=0
  const buildings:Building[]=[]
  for(const [index,item] of data.features.entries()) {
    const feature=item as {properties?:Record<string,unknown>;geometry?:{type:string;coordinates:unknown}}
    const height=feature.properties?.[field],g=feature.geometry
    if(typeof height!=='number'||!Number.isFinite(height)||height<.1||height>20000)throw new Error(`第 ${index+1} 栋建筑的 ${field} 高度无效；请检查高度字段（米）`)
    if(!g||!['Polygon','MultiPolygon'].includes(g.type))throw new Error(`第 ${index+1} 栋建筑不是 Polygon/MultiPolygon`)
    const polygons=g.type==='Polygon'?[g.coordinates]:g.coordinates
    if(!Array.isArray(polygons)||!polygons.length)throw new Error('建筑轮廓为空')
    for(const polygon of polygons) {
      if(!Array.isArray(polygon)||!polygon.length)throw new Error('建筑轮廓为空')
      const rings=polygon.map((ring:unknown)=>{
        if(!Array.isArray(ring)||ring.length<4)throw new Error('建筑轮廓至少需要四个闭合坐标点')
        vertices+=ring.length;if(vertices>100000)throw new Error('建筑顶点超过 100,000 个显示限制')
        const points=ring.map((p:unknown):[number,number]=>{
          if(!Array.isArray(p)||typeof p[0]!=='number'||typeof p[1]!=='number'||!Number.isFinite(p[0])||!Number.isFinite(p[1]))throw new Error('建筑坐标不是有效数字')
          const x=mode==='LOCAL_ENU'?p[0]:(p[0]-b.originLongitude)*scale,y=mode==='LOCAL_ENU'?p[1]:(p[1]-b.originLatitude)*111320
          if(x<-.01||y<-.01||x>b.widthM+.01||y>b.lengthM+.01)throw new Error('建筑超出区域范围，请核对坐标原点和范围')
          return [x,y]
        })
        const first=points[0],last=points[points.length-1]
        if(Math.abs(first[0]-last[0])>1e-5||Math.abs(first[1]-last[1])>1e-5)throw new Error('建筑轮廓未闭合')
        return points
      })
      buildings.push({height,rings})
    }
  }
  return buildings
}
