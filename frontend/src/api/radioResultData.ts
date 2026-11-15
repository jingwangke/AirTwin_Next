import limits from '../../../compute/radio_limits.json';
export const RADIO_LAYER_SCHEMA_VERSION=5;
export interface Layer {
    heightM: number;
    cellCenters: number[][];
    rssDbm: (number | null)[];
    sinrDb: (number | null)[];
    interferencePowerW?: (number | null)[];
    communicationRisk?: (number | null)[];
    samplingCoverage?: {indoorExcluded?:number;indoorCells?:number};
    sampleSource?: number[];
}
export function radioSourceLabel(source:number|undefined) {
    return source===0?'建筑内部 · 未计算':source===1?'Sionna · 室外':source===2?'历史直达估算':source===3?'历史遮挡估算':
        source===4?'Sionna · 室内':source===5?'室外 · 未求得路径':source===6?'室内 · 未求得路径':undefined;
}
export function parseRadioResult(value: unknown): {
    layers: Layer[];
    gridResolutionM: number;
    radioLayerSchemaVersion?:number;
} | null {
    if (!value || typeof value !== 'object')
        return null;
    const v = value as {
        layers?: Layer[];
        gridResolutionM?: number;
        radioLayerSchemaVersion?:number;
    };
    if (!Array.isArray(v.layers) || !v.layers.length || v.layers.length > 5 || typeof v.gridResolutionM !== 'number' || !Number.isFinite(v.gridResolutionM) || v.gridResolutionM <= 0)
        return null;
    const nativeOnly=v.radioLayerSchemaVersion===RADIO_LAYER_SCHEMA_VERSION;
    const sourceCodes=nativeOnly?new Set([1,4,5,6]):new Set([0,1,2,3]);
    const missingCodes=new Set([0,5,6]);
    let total = 0;
    for (const l of v.layers) {
        if (!l || !Number.isFinite(l.heightM) || !Array.isArray(l.cellCenters) || !l.cellCenters.length)
            return null;
        total += l.cellCenters.length;
        if (total > limits.maxCells || l.cellCenters.some(p => !Array.isArray(p) || p.length !== 3 || p.some(x => !Number.isFinite(x))))
            return null;
        for (const data of [l.rssDbm, l.sinrDb])
            if (!Array.isArray(data) || data.length !== l.cellCenters.length || data.some(x => x !== null && (typeof x !== 'number' || !Number.isFinite(x))))
                return null;
        if ((nativeOnly||l.sampleSource!==undefined) && (!Array.isArray(l.sampleSource)||l.sampleSource.length!==l.cellCenters.length||
            l.sampleSource.some((s,i)=>!sourceCodes.has(s)||
                (missingCodes.has(s)!==(l.rssDbm[i]===null))||(nativeOnly&&(l.rssDbm[i]===null)!==(l.sinrDb[i]===null)))))
            return null;
        for (const key of ['interferencePowerW', 'communicationRisk'] as const) {
            const data = l[key];
            if (data === undefined) continue;
            if (!Array.isArray(data) || data.length !== l.cellCenters.length || data.some(x => x !== null &&
                (typeof x !== 'number' || !Number.isFinite(x) || x < 0 || (key === 'communicationRisk' && (!Number.isInteger(x) || x > 2)))))
                return null;
        }
    }
    return { layers: v.layers, gridResolutionM: v.gridResolutionM,radioLayerSchemaVersion:v.radioLayerSchemaVersion };
}
