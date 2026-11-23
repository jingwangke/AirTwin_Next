import { computed, defineComponent, reactive, shallowRef } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { cityMapOverviewBounds } from '../api/cityMapArchive'
import { projectLocalPoint, type GeographicBounds } from '../api/cityMapRegion'
import type { SceneDocument } from '../api/buildingGeometry'
import type { StationDraftMarker, StationGroundPoint } from '../api/sceneStationEdit'
import { cityMapAssetQuery } from '../composables/sceneBuildings'
import BuildingScene from './BuildingScene'

export const CityMapPreview=defineComponent((props:{project:string;assetId:string;picking?:boolean;onDraw?:(range:GeographicBounds)=>void;onCancelDraw?:()=>void;
    regionFrame?:SceneDocument['bounds'];referenceFrame?:SceneDocument['bounds'];pickingStation?:boolean;stationDrafts?:readonly StationDraftMarker[];
    onStationPlace?:(point:StationGroundPoint)=>void;onStationCancel?:()=>void})=>{
    const focused=shallowRef(!!(props.regionFrame??props.referenceFrame)),viewReset=shallowRef(0);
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
    function projectFrame(frame:SceneDocument['bounds']|undefined) {
        const bounds=view.value?.document?.bounds;
        if(!frame||!bounds)return undefined;
        const sw=projectLocalPoint({xM:0,yM:0},frame,bounds);
        const ne=projectLocalPoint({xM:frame.widthM,yM:frame.lengthM},frame,bounds);
        // A region from another imported map must not move this camera off-map.
        const tolerance=1;
        if(![sw.xM,sw.yM,ne.xM,ne.yM].every(Number.isFinite)||sw.xM < -tolerance||sw.yM < -tolerance||
            ne.xM > bounds.widthM+tolerance||ne.yM > bounds.lengthM+tolerance)return undefined;
        return {westM:Math.max(0,sw.xM),southM:Math.max(0,sw.yM),eastM:Math.min(bounds.widthM,ne.xM),northM:Math.min(bounds.lengthM,ne.yM)};
    }
    // A saved region guides the camera, but is not a selection in this import.
    const boundary=computed(()=>projectFrame(props.regionFrame));
    const focusTarget=computed(()=>boundary.value??projectFrame(props.referenceFrame));
    const focusBounds=computed(()=>focused.value?focusTarget.value:undefined);
    const markers=computed(()=>{
        const frame=props.regionFrame,bounds=view.value?.document?.bounds;
        return frame&&bounds?(props.stationDrafts??[]).map(draft=>({...draft,...projectLocalPoint(draft,frame,bounds)})):[];
    });
    return ()=> <section class="city-map-preview" aria-label="城市地图总览">
        {query.data&&view.value?.document?<BuildingScene project={props.project} version={0} document={view.value.document} cityPreviewMap={query.data}
            regionBoundary={props.picking?undefined:boundary.value} focusBounds={focusBounds.value} viewReset={viewReset.value} pickingRegion={props.picking} onRegionDraw={range=>{props.onDraw?.(range);focused.value=true;}} onRegionCancel={props.onCancelDraw}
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
        {view.value?.document&&<div class="city-selection-tools" role="group" aria-label="仿真区域定位">
            <button type="button" class="btn secondary" aria-pressed={!focusBounds.value} onClick={()=>{focused.value=false;viewReset.value++;}}>整图俯视</button>
            <button type="button" class="btn secondary" disabled={!focusTarget.value} aria-pressed={!!focusBounds.value} onClick={()=>{focused.value=true;viewReset.value++;}}>定位当前区域</button>
        </div>}
    </section>
},{name:'CityMapPreview',props:['project','assetId','picking','onDraw','onCancelDraw','regionFrame','referenceFrame','pickingStation','stationDrafts','onStationPlace','onStationCancel']})
