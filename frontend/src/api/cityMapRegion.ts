export const CITY_MAP_BOUNDS='_map_bounds';
export const METERS_PER_DEGREE=111320;
export interface GeographicBounds {west:number;south:number;east:number;north:number}

export function regionFrame(range:GeographicBounds) {
    const {west,south,east,north}=range;
    return {originLongitude:west,originLatitude:south,
        widthM:(east-west)*METERS_PER_DEGREE*Math.cos(south*Math.PI/180),
        lengthM:(north-south)*METERS_PER_DEGREE,maxAltitudeM:500};
}

/** Convert a map hit or marker between two local coordinate frames via WGS84. */
export function projectLocalPoint(point:{xM:number;yM:number},from:ReturnType<typeof regionFrame>,to:ReturnType<typeof regionFrame>) {
    const eastScale=(latitude:number)=>METERS_PER_DEGREE*Math.cos(latitude*Math.PI/180);
    return {xM:(from.originLongitude-to.originLongitude+point.xM/eastScale(from.originLatitude))*eastScale(to.originLatitude),
        yM:(from.originLatitude-to.originLatitude)*METERS_PER_DEGREE+point.yM};
}
export function containsRegion(extent:GeographicBounds,range:GeographicBounds) {
    const e=1e-8;
    const {widthM,lengthM}=regionFrame(range);
    return widthM>=10&&lengthM>=10&&range.west>=extent.west-e&&range.south>=extent.south-e
        &&range.east<=extent.east+e&&range.north<=extent.north+e;
}
function valid(range:GeographicBounds) {
    const {west,south,east,north}=range;
    return [west,south,east,north].every(Number.isFinite)&&west>=-180&&east<=180&&south>=-89&&north<=89&&west<east&&south<north;
}

/** Import only an explicit WGS84 bounding box or one rectangular GeoJSON polygon. */
export function parseRegionFile(text:string):{range:GeographicBounds;name?:string} {
    const data=JSON.parse(text.replace(/^\uFEFF/,''));
    if(!data||typeof data!=='object')throw Error('无效的范围 JSON');
    const feature=data.type==='FeatureCollection'&&Array.isArray(data.features)&&data.features.length===1?data.features[0]:data;
    const geometry=feature?.type==='Feature'?feature.geometry:feature;
    let range:GeographicBounds;
    if(geometry?.type==='Polygon') {
        const ring=Array.isArray(geometry.coordinates)&&geometry.coordinates.length===1?geometry.coordinates[0]:null;
        if(!Array.isArray(ring)||ring.length!==5||ring.some(p=>!Array.isArray(p)||p.length<2||!Number.isFinite(p[0])||!Number.isFinite(p[1]))||
            ring[0][0]!==ring[4][0]||ring[0][1]!==ring[4][1])
            throw Error('GeoJSON 只支持一个闭合的经纬度矩形');
        const points=ring.slice(0,4);
        const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
        if(new Set(xs).size!==2||new Set(ys).size!==2||new Set(points.map(p=>p[0]+':'+p[1])).size!==4||
            points.some((p,i)=>(p[0]===ring[i+1][0])===(p[1]===ring[i+1][1])))
            throw Error('GeoJSON 四边必须平行于经纬线');
        range={west:Math.min(...xs),south:Math.min(...ys),east:Math.max(...xs),north:Math.max(...ys)};
    }else{
        const box=data.bbox??data;
        range=Array.isArray(box)&&box.length===4?{west:box[0],south:box[1],east:box[2],north:box[3]}:
            {west:box.west,south:box.south,east:box.east,north:box.north};
    }
    if(!valid(range))throw Error('请提供有效且不跨日期变更线的 WGS84 经纬度范围');
    const name=feature?.properties?.name??data.name;
    return {range,name:typeof name==='string'&&name.trim()?name.trim().slice(0,100):undefined};
}
