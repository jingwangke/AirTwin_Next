import { computed, reactive } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { buildingGeometry, type SceneDocument } from '../api/buildingGeometry'
import { pid, springAsset } from '../api/spring'
import { readCityMapArchive, type CityMap } from '../api/cityMapArchive'
import { CITY_MAP_BOUNDS } from '../api/cityMapRegion'

export function cityMapAssetQuery(project:string,id:string) {
  return {
    queryKey:['city-map-asset',project,id],
    queryFn:async({signal}:{signal:AbortSignal})=>readCityMapArchive(await springAsset(`${pid(project)}/assets/${encodeURIComponent(id)}/content`,signal)),
    retry:false,staleTime:Infinity,
  }
}
export function useSceneBuildings(source:()=>{project:string; document:SceneDocument; version:number}|undefined) {
  const cache=useQueryClient()
  return reactive(useQuery(computed(()=>{
    const scene=source(), document=scene?.document
    return {
      queryKey:['building-geometry',scene?.project,document?.buildingAssetId,document?.cityMapRegion,scene?.version,document?.geometrySettings,document?.bounds],
      enabled:!!document?.buildingAssetId,
      queryFn:async({signal}:{signal:AbortSignal})=>{
        if(!scene||!document?.buildingAssetId) return {buildings:[],map:null}
        let map:CityMap|null=null
        let geometry:ArrayBuffer|Uint8Array
        if(document.cityMapRegion){
          const city=await cache.fetchQuery<CityMap>(cityMapAssetQuery(scene.project,document.buildingAssetId))
          map=city
          if(document.cityMapRegion===CITY_MAP_BOUNDS)return {buildings:[],map}
          geometry=city.region(document.cityMapRegion)
        }else{
          const bytes=await springAsset(`${pid(scene.project)}/assets/${encodeURIComponent(document.buildingAssetId)}/content`,signal)
          if(new Uint8Array(bytes)[0]===80&&new Uint8Array(bytes)[1]===75)throw new Error('建筑底图需要 GeoJSON，当前区域使用 SHP ZIP。')
          geometry=bytes
        }
        return {buildings:buildingGeometry(JSON.parse(new TextDecoder().decode(geometry).replace(/^\uFEFF/,'')),document),map}
      },
      retry:false,staleTime:Infinity,
    }
  })))
}
