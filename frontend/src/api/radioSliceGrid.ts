export function radioSliceGrid(points:number[][],grid:number,width:number,length:number) {
    if(!points.length||!(grid>0))return null;
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for(const [x,y] of points){minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);}
    const cols=Math.round((maxX-minX)/grid)+1,rows=Math.round((maxY-minY)/grid)+1;
    if(rows*cols!==points.length)return null;
    const indices=new Int32Array(points.length).fill(-1);
    for(let i=0;i<points.length;i++){
        const [x,y]=points[i];
        const col=Math.round((x-minX)/grid),row=Math.round((y-minY)/grid),j=row*cols+col;
        if(indices[j]!==-1||Math.abs(x-minX-col*grid)>grid*.001||Math.abs(y-minY-row*grid)>grid*.001)return null;
        indices[j]=i;
    }
    const left=minX-grid/2,bottom=minY-grid/2;
    const x0=Math.max(0,left),y0=Math.max(0,bottom),x1=Math.min(width,left+cols*grid),y1=Math.min(length,bottom+rows*grid);
    if(x1<=x0||y1<=y0)return null;
    const uv=(x:number,y:number)=>[(x-left)/(cols*grid),(y-bottom)/(rows*grid)] as const;
    const sampleAt=(x:number,y:number)=>{
        if(x<x0||x>x1||y<y0||y>y1)return undefined;
        const [u,v]=uv(x,y);
        return indices[Math.min(rows-1,Math.floor(v*rows))*cols+Math.min(cols-1,Math.floor(u*cols))];
    };
    return {cols,rows,indices,x0,y0,x1,y1,uv,sampleAt};
}

// Visual lift for a slice sharing a roof/ground elevation. The queried height
// and RF values still come from the original sample, never this render offset.
export const RADIO_SLICE_LIFT_M=.15;
