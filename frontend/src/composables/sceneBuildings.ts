import { computed, reactive } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { buildingGeometry, type SceneDocument } from '../api/buildingGeometry'
import { pid, ServiceError, spring, springAsset } from '../api/spring'
import { readCityMapArchive, type CityMap, type CityTileManifest } from '../api/cityMapArchive'
import { CITY_MAP_BOUNDS } from '../api/cityMapRegion'

export function cityMapAssetQuery(project:string,id:string) {
  return {
    queryKey:['city-map-asset',project,id],
    queryFn:async({signal}:{signal:AbortSignal}):Promise<CityMap>=>{
      const asset=`${pid(project)}/assets/${encodeURIComponent(id)}`;
      try{
        const manifest=await spring<CityTileManifest>(asset+'/map/manifest',{signal});
        if(manifest.version!==2||!Array.isArray(manifest.tiles))throw Error('无效的城市地图清单');
        return {name:manifest.mapName??'城市地图',manifest,indexed:true,
          tile:(tile,s)=>springAsset(asset+'/map/tiles/'+encodeURIComponent(tile),s,2_000_000),
          region:async(region,s)=>new Uint8Array(await springAsset(asset+'/map/regions/'+encodeURIComponent(region),s)),
          overview:manifest.overview_url? s=>springAsset(asset+'/map/overview',s,12_000_000):undefined};
      }catch(error){
        if(!(error instanceof ServiceError)||error.code!==404)throw error;
        return readCityMapArchive(await springAsset(asset+'/content',signal));
      }
    },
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
          geometry=await city.region(document.cityMapRegion,signal)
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
