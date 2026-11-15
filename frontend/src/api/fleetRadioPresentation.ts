import { radioSurfaceRatio, type RadioMetric } from './radioMetrics'
import type { Layer } from './radioResultData'
import { RADIO_SLICE_LIFT_M } from './radioSliceGrid'
import { planningReliefSpan, RADIO_SURFACE_LIFT_M } from './radioSurfaceGeometry'

export function fleetRadioPresentation(layer:Layer,metric:RadioMetric,shape:'slice'|'surface',
    width:number,length:number,grid:number,flight:{min:number;max:number}) {
    let peakRatio=0
    if(shape==='surface')for(const value of layer[metric]??[]){
        if(value!=null)peakRatio=Math.max(peakRatio,radioSurfaceRatio(metric,value))
    }
    const peakM=layer.heightM+(shape==='surface'
        ?RADIO_SURFACE_LIFT_M+planningReliefSpan(width,length,grid)*peakRatio
        :RADIO_SLICE_LIFT_M)
    const clearanceM=Math.max(3,Math.min(25,grid*.7,Math.max(width,length)*.02))
    const liftM=Math.max(0,Math.ceil(peakM+clearanceM-flight.min))
    return {liftM,topM:Math.max(peakM,flight.max+liftM)}
}
