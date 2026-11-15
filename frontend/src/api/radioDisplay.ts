// Match the original AirTwin RSS display only: up to three eight-neighbour
// passes, at least two valid neighbours, then the current legend's weak end.
// Never write back to the result used by probes, exports or coverage statistics.
export function fillRssForDisplay(points:number[][],raw:(number|null)[],grid:number,floor:number) {
    const display=raw.slice();
    if(!display.includes(null))return display;
    const [x0,y0]=points[0];
    const xs=points.map(p=>Math.round((p[0]-x0)/grid)),ys=points.map(p=>Math.round((p[1]-y0)/grid));
    const index=new Map<string,number>();
    const key=(x:number,y:number)=>`${x},${y}`;
    for(let i=0;i<raw.length;i++)index.set(key(xs[i],ys[i]),i);
    const missing=raw.flatMap((value,i)=>value===null?[i]:[]);
    const neighbours=missing.map(i=>{
        const adjacent:number[]=[];
        for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
            if(!dx&&!dy)continue;
            const next=index.get(key(xs[i]+dx,ys[i]+dy));
            if(next!==undefined)adjacent.push(next);
        }
        return adjacent;
    });
    let pending=missing.map((_,i)=>i);
    for(let step=0;step<3&&pending.length;step++){
        const fills:[number,number][]=[],next:number[]=[];
        for(const j of pending){
            let sum=0,count=0;
            for(const i of neighbours[j]){const value=display[i];if(value!==null){sum+=value;count++;}}
            if(count>=2)fills.push([missing[j],sum/count]);else next.push(j);
        }
        if(!fills.length)break;
        for(const [i,value] of fills)display[i]=value;
        pending=next;
    }
    return display.map(value=>value??floor);
}
