import * as THREE from 'three';
import type { SceneDocument } from '../../api/buildingGeometry';
import type { CityMap, CityTileManifest } from '../../api/cityMapArchive';

type Bounds = SceneDocument['bounds'];
type Tile = {id:string; bounds_m:[number,number,number,number]};
const root = `${import.meta.env.BASE_URL}models/guangzhou-context`;

export function hasGuangzhouContext(bounds:Bounds) {
    const east = bounds.originLongitude + bounds.widthM / (111320 * Math.cos(THREE.MathUtils.degToRad(bounds.originLatitude)));
    const north = bounds.originLatitude + bounds.lengthM / 111320;
    // Load this local cache only for campus-area scenes, not for unrelated uploads.
    return bounds.originLongitude >= 113.31 && east <= 113.39 &&
        bounds.originLatitude >= 23.12 && north <= 23.2;
}

export function contextGeometry(buffer:ArrayBuffer, bounds:Bounds|null, scale:THREE.Vector2, offset:THREE.Vector2) {
    if (buffer.byteLength < 16 || new TextDecoder().decode(new Uint8Array(buffer,0,7)) !== 'ATPNRM1')
        throw new Error('Unsupported Guangzhou building tile');
    const header = new DataView(buffer);
    const vertices = header.getUint32(8,true), indices = header.getUint32(12,true);
    const indexOffset = 16+vertices*12;
    if (indexOffset+indices*4 !== buffer.byteLength || indices%3) throw new Error('Invalid Guangzhou building tile length');
    const positions = new Float32Array(buffer,16,vertices*3);
    const faces = new Uint32Array(buffer,indexOffset,indices);
    if(!bounds) {
        if(faces.some(index=>index>=vertices))throw new Error('Invalid Guangzhou building tile index');
        for(let i=0;i<positions.length;i+=3) {
            positions[i]=positions[i]*scale.x+offset.x;
            positions[i+1]=positions[i+1]*scale.y+offset.y;
        }
        return new THREE.BufferGeometry()
            .setAttribute('position',new THREE.BufferAttribute(positions,3))
            .setIndex(new THREE.BufferAttribute(faces,1));
    }
    const parents = Uint32Array.from({length:vertices},(_,i)=>i);
    function rootOf(i:number) {
        while (parents[i]!==i) {parents[i]=parents[parents[i]];i=parents[i];}
        return i;
    }
    for (let i=0;i<faces.length;i+=3) {
        const a=faces[i], b=faces[i+1], c=faces[i+2];
        if (a>=vertices||b>=vertices||c>=vertices) throw new Error('Invalid Guangzhou building tile index');
        const parent=rootOf(a);
        parents[rootOf(b)]=parent;
        parents[rootOf(c)]=parent;
    }
    // Discard entire footprints touching the simulation rectangle, even if
    // none of their vertices is inside it. Keep authoritative scene geometry there.
    const extents = new Map<number,[number,number,number,number]>();
    for (let i=0;i<vertices;i++) {
        const x=positions[i*3]=positions[i*3]*scale.x+offset.x;
        const y=positions[i*3+1]=positions[i*3+1]*scale.y+offset.y;
        const id=rootOf(i), box=extents.get(id);
        if (box) {
            box[0]=Math.min(box[0],x);box[1]=Math.min(box[1],y);
            box[2]=Math.max(box[2],x);box[3]=Math.max(box[3],y);
        } else extents.set(id,[x,y,x,y]);
    }
    const blocked = new Set<number>();
    for (const [id,[x0,y0,x1,y1]] of extents)
        if(x0<=bounds.widthM && x1>=0 && y0<=bounds.lengthM && y1>=0)blocked.add(id);
    let kept=0;
    for(let i=0;i<faces.length;i+=3)if(!blocked.has(rootOf(faces[i]))) {
        faces[kept++]=faces[i];faces[kept++]=faces[i+1];faces[kept++]=faces[i+2];
    }
    if(!kept)return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
    geometry.setIndex(new THREE.BufferAttribute(faces.subarray(0,kept),1));
    return geometry;
}

export async function loadGuangzhouContext(bounds:Bounds, signal:AbortSignal, add:(geometry:THREE.BufferGeometry)=>void, map?:CityMap|null, overview=false,panorama=false,detailBounds?:{westM:number;southM:number;eastM:number;northM:number}) {
    let data:CityTileManifest;
    if(map)data=map.manifest;
    else {
        const response = await fetch(`${root}/manifest.json`,{signal});
        if(!response.ok || !response.headers.get('content-type')?.includes('application/json'))return 0;
        data=await response.json();
    }
    if(data.version!==2 || !Array.isArray(data.tiles))return 0;
    const scale=new THREE.Vector2(
        111320*Math.cos(THREE.MathUtils.degToRad(bounds.originLatitude))/data.meters_per_longitude_degree,
        111320/data.meters_per_latitude_degree,
    );
    const offset=new THREE.Vector2((data.origin_wgs84[0]-bounds.originLongitude)*scale.x*data.meters_per_longitude_degree,
        (data.origin_wgs84[1]-bounds.originLatitude)*111320);
    if(![scale.x,scale.y,offset.x,offset.y].every(Number.isFinite))return 0;
    let tiles=data.tiles.filter(tile=>/^\d+_\d+$/.test(tile.id)&&Array.isArray(tile.bounds_m));
    const window=detailBounds??{westM:0,southM:0,eastM:bounds.widthM,northM:bounds.lengthM};
    const centerX=(window.westM+window.eastM)/2,centerY=(window.southM+window.northM)/2;
    const distance=({bounds_m:[x0,y0,x1,y1]}:Tile)=>Math.hypot((x0+x1)*.5*scale.x+offset.x-centerX,
        (y0+y1)*.5*scale.y+offset.y-centerY);
    tiles.sort((a,b)=>distance(a)-distance(b));
    if(map?.indexed){
        const nearby=tiles.filter(({bounds_m:[x0,y0,x1,y1]})=>x1*scale.x+offset.x>=window.westM-2500&&x0*scale.x+offset.x<=window.eastM+2500&&
            y1*scale.y+offset.y>=window.southM-2500&&y0*scale.y+offset.y<=window.northM+2500);
        if(map.overview&&(panorama||nearby.length>100)){
            const buffer=await map.overview(signal);
            if(signal.aborted)return 0;
            const geometry=contextGeometry(buffer,null,scale,offset);
            if(geometry){add(geometry);return 1;}
            return 0;
        }
        tiles=nearby.slice(0,100);
    }
    let next=0, loaded=0;
    await Promise.all(Array.from({length:Math.min(4,tiles.length)},async()=>{
        while (!signal.aborted && next<tiles.length) {
            const tile=tiles[next++];
            try {
                let buffer:ArrayBuffer|undefined;
                if(map) {
                    await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
                    buffer=await map.tile(tile.id,signal);
                } else {
                    const tileResponse=await fetch(`${root}/tiles/${tile.id}.bin`,{signal});
                    if(!tileResponse.ok)continue;
                    buffer=await tileResponse.arrayBuffer();
                }
                if(signal.aborted)return;
                if(!buffer)continue;
                const geometry=contextGeometry(buffer,overview?null:bounds,scale,offset);
                if(geometry){add(geometry);loaded++;}
            } catch(error) {
                if(!signal.aborted)console.warn('Guangzhou context tile skipped',tile.id,error);
            }
        }
    }));
    return loaded;
}
