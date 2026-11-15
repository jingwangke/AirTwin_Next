import type { Layer } from './radioResultData'

export function radioSummary(layer:Layer, threshold:unknown) {
  let samples=0,sum=0,min=Infinity,covered=0,indoor=0,indoorSamples=0,direct=0,shadow=0
  for(const [i,value] of layer.rssDbm.entries()) {
    const source=layer.sampleSource?.[i]
    if(source===0||source===4||source===6){indoor++;if(source===4&&value!==null)indoorSamples++;continue}
    if(source===2)direct++
    if(source===3)shadow++
    if(value===null) continue
    samples++;sum+=value;min=Math.min(min,value)
    if(typeof threshold==='number'&&value>=threshold) covered++
  }
  const sampling=layer.samplingCoverage
  const excluded=layer.sampleSource?indoor:sampling?.indoorExcluded
  const outdoor=typeof excluded==='number'&&Number.isInteger(excluded)&&excluded>=0&&excluded<=layer.cellCenters.length-samples
    ?layer.cellCenters.length-excluded:null
  // Older incomplete maps expose only a known minimum, not an exact coverage rate.
  return {samples,total:layer.cellCenters.length,mean:samples?sum/samples:null,min:samples?min:null,
    outdoor,indoor:outdoor===null?null:layer.cellCenters.length-outdoor,indoorSamples,missing:outdoor===null?null:outdoor-samples,
    completeness:outdoor?100*samples/outdoor:null,direct,shadow,
    coverage:outdoor&&typeof threshold==='number'&&Number.isFinite(threshold)?100*covered/outdoor:null}
}
