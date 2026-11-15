import { computed, defineComponent, reactive } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { cityMapOverviewBounds } from '../api/cityMapArchive'
import { projectLocalPoint, type GeographicBounds } from '../api/cityMapRegion'
import type { SceneDocument } from '../api/buildingGeometry'
import type { StationDraftMarker, StationGroundPoint } from '../api/sceneStationEdit'
import { cityMapAssetQuery } from '../composables/sceneBuildings'
import BuildingScene from './BuildingScene'

export const CityMapPreview=defineComponent((props:{project:string;assetId:string;picking?:boolean;onDraw?:(range:GeographicBounds)=>void;onCancelDraw?:()=>void;
    regionFrame?:SceneDocument['bounds'];pickingStation?:boolean;stationDrafts?:readonly StationDraftMarker[];
    onStationPlace?:(point:StationGroundPoint)=>void;onStationCancel?:()=>void})=>{
    const query=reactive(useQuery(computed(()=>cityMapAssetQuery(props.project,props.assetId))))
    const view=computed(()=>{
        if(!query.data)return null
        try{
            const document:SceneDocument={name:query.data.name,bounds:cityMapOverviewBounds(query.data.manifest),baseStations:[]}
            return {document,error:''}
        }catch(error){
            return {document:null,error:error instanceof Error?error.message:'地图范围无效'}
        }
    })
    const boundary=computed(()=>{
        const frame=props.regionFrame,bounds=view.value?.document?.bounds;
        if(!frame||!bounds||props.picking)return undefined;
        const sw=projectLocalPoint({xM:0,yM:0},frame,bounds);
        const ne=projectLocalPoint({xM:frame.widthM,yM:frame.lengthM},frame,bounds);
        return {westM:sw.xM,southM:sw.yM,eastM:ne.xM,northM:ne.yM};
    });
    const markers=computed(()=>{
        const frame=props.regionFrame,bounds=view.value?.document?.bounds;
        return frame&&bounds?(props.stationDrafts??[]).map(draft=>({...draft,...projectLocalPoint(draft,frame,bounds)})):[];
    });
    return ()=> <section class="city-map-preview" aria-label="城市地图总览">
        {query.data&&view.value?.document?<BuildingScene project={props.project} version={0} document={view.value.document} cityPreviewMap={query.data}
            regionBoundary={boundary.value} pickingRegion={props.picking} onRegionDraw={props.onDraw} onRegionCancel={props.onCancelDraw}
            pickingStation={props.pickingStation&&!!props.regionFrame} stationDrafts={markers.value} onStationCancel={props.onStationCancel}
            onStationPlace={point=>{
                const bounds=view.value?.document?.bounds, frame=props.regionFrame;
                if(bounds&&frame)props.onStationPlace?.(projectLocalPoint(point,bounds,frame));
            }}/>
            :view.value?.error?<div class="scene-message" role="alert">{view.value.error}</div>
            :query.isError?<div class="scene-message" role="alert">
                {query.error instanceof Error?query.error.message:'地图读取失败'}
                <button type="button" class="btn secondary" onClick={()=>void query.refetch()}>重试</button>
            </div>:<div class="scene-message" role="status">正在加载城市地图…</div>}
    </section>
},{name:'CityMapPreview',props:['project','assetId','picking','onDraw','onCancelDraw','regionFrame','pickingStation','stationDrafts','onStationPlace','onStationCancel']})
