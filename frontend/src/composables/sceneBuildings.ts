import { computed, reactive } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { buildingGeometry, type SceneDocument } from '../api/buildingGeometry'
import { pid, springAsset } from '../api/spring'

export function useSceneBuildings(source:()=>{project:string; document:SceneDocument; version:number}|undefined) {
  return reactive(useQuery(computed(()=>{
    const scene=source(), document=scene?.document
    return {
      queryKey:['building-geometry',scene?.project,document?.buildingAssetId,scene?.version,document?.geometrySettings,document?.bounds],
      enabled:!!document?.buildingAssetId,
      queryFn:async({signal}:{signal:AbortSignal})=>{
        if(!scene||!document?.buildingAssetId) return []
        const bytes=await springAsset(`${pid(scene.project)}/assets/${encodeURIComponent(document.buildingAssetId)}/content`,signal)
        if(new Uint8Array(bytes)[0]===80&&new Uint8Array(bytes)[1]===75)throw new Error('建筑底图需要 GeoJSON，当前区域使用 SHP ZIP。')
        return buildingGeometry(JSON.parse(new TextDecoder().decode(bytes).replace(/^\uFEFF/,'')),document)
      },
      retry:false,staleTime:Infinity,
    }
  })))
}
