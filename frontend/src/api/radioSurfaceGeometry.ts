export type SurfaceVertex = [x:number,y:number,sample:number]
export type SurfaceRenderVertex = [x:number,y:number,z:number,r:number,g:number,b:number,sample:number]
export const RADIO_SURFACE_LIFT_M=.02

/** Bounded visual exaggeration, independent of the height sampled by the solver. */
export function surfaceReliefSpan(width:number,length:number,grid:number) {
    return Math.min(Math.max(width,length,grid)*.15,grid*10)
}

/** Lower relief when trajectories and the wireless surface share a view. */
export function planningReliefSpan(width:number,length:number,grid:number) {
    return Math.min(Math.max(width,length,grid)*.055,grid*3)
}

/** Crop the polygon without collapsing out-of-bounds vertices onto the edge. */
export function clipSurfaceTriangle(face:SurfaceRenderVertex[],width:number,length:number):SurfaceRenderVertex[][] {
    if(face.every(([x,y])=>x>=0&&x<=width&&y>=0&&y<=length))return [face]
    let polygon=face
    for(const [axis,bound,sign] of [[0,0,1],[0,width,-1],[1,0,1],[1,length,-1]] as const){
        const next:SurfaceRenderVertex[]=[]
        for(let i=0;i<polygon.length;i++){
            const a=polygon[(i+polygon.length-1)%polygon.length],b=polygon[i]
            const insideA=sign*(a[axis]-bound)>=0,insideB=sign*(b[axis]-bound)>=0
            if(insideA!==insideB){
                const ratio=(bound-a[axis])/(b[axis]-a[axis])
                const cross=a.map((v,k)=>k===6?(ratio<.5?v:b[k]):v+(b[k]-v)*ratio) as SurfaceRenderVertex
                cross[axis]=bound
                next.push(cross)
            }
            if(insideB)next.push(b)
        }
        polygon=next
    }
    return polygon.slice(2).map((point,i)=>[polygon[0],polygon[i+1],point])
}

/** Join only complete adjacent grid squares. A lone valid sample remains a small
 * patch covering its original cell; no triangle bridges a missing row, column or cell. Categorical values
 * are always flat steps, not a blend of risk classes. */
export function* surfaceFaces(points:number[][], values:(number|null)[], grid:number, stepped:boolean, extendCompleteGrid=false):Generator<[SurfaceVertex,SurfaceVertex,SurfaceVertex]> {
    if(!points.length)return
    const [originX,originY]=points[0]
    const ix=(p:number[])=>Math.round((p[0]-originX)/grid)
    const iy=(p:number[])=>Math.round((p[1]-originY)/grid)
    const key=(x:number,y:number)=>x+','+y
    const samples=new Map<string,number>(), used=new Set<number>()
    points.forEach((p,i)=>{
        if(values[i]==null)return
        if(Math.abs(p[0]-originX-ix(p)*grid)>grid*.001||Math.abs(p[1]-originY-iy(p)*grid)>grid*.001)return
        samples.set(key(ix(p),iy(p)),i)
    })
    const vertex=(i:number):SurfaceVertex=>[points[i][0],points[i][1],i]
    // For a full display grid, add the half-cell rim on every side so the
    // curved surface and the per-cell horizontal slice cover the same area.
    if(extendCompleteGrid&&!stepped&&samples.size===points.length){
        let xMin=0,xMax=0,yMin=0,yMax=0
        for(const p of points){const x=ix(p),y=iy(p);xMin=Math.min(xMin,x);xMax=Math.max(xMax,x);yMin=Math.min(yMin,y);yMax=Math.max(yMax,y)}
        if((xMax-xMin+1)*(yMax-yMin+1)===samples.size){
            const at=(x:number,y:number):SurfaceVertex=>{
                const cx=Math.max(xMin,Math.min(xMax,x)),cy=Math.max(yMin,Math.min(yMax,y))
                const i=samples.get(key(cx,cy))!
                return [points[i][0]+(x-cx)*grid/2,points[i][1]+(y-cy)*grid/2,i]
            }
            for(let y=yMin-1;y<=yMax;y++)for(let x=xMin-1;x<=xMax;x++){
                const a=at(x,y),b=at(x+1,y),c=at(x+1,y+1),d=at(x,y+1)
                yield [a,b,c];yield [a,c,d]
            }
            return
        }
    }
    if(!stepped) for(const a of samples.values()) {
        const x=ix(points[a]),y=iy(points[a])
        const b=samples.get(key(x+1,y)),c=samples.get(key(x+1,y+1)),d=samples.get(key(x,y+1))
        if(b===undefined||c===undefined||d===undefined)continue
        for(const i of [a,b,c,d])used.add(i)
        yield [vertex(a),vertex(b),vertex(c)]
        yield [vertex(a),vertex(c),vertex(d)]
    }
    const half=grid/2
    for(let i=0;i<points.length;i++){
        if(values[i]==null||used.has(i))continue
        const [x,y]=points[i]
        const a:SurfaceVertex=[x-half,y-half,i],b:SurfaceVertex=[x+half,y-half,i],c:SurfaceVertex=[x+half,y+half,i],d:SurfaceVertex=[x-half,y+half,i]
        yield [a,b,c]
        yield [a,c,d]
    }
}
