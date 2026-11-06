export function overlayFits(data:{gridResolutionM:number;layers:{heightM:number;cellCenters:number[][]}[]},width:number,length:number) {
  const half=data.gridResolutionM/2
  return data.layers.every(layer=>layer.cellCenters.every(p=>p[0]>=-half&&p[1]>=-half&&p[0]<=width+half&&p[1]<=length+half&&Math.abs(p[2]-layer.heightM)<.01))
}
export function clippedCell(p:number[],grid:number,width:number,length:number):number[]|null {
  const x0=Math.max(0,p[0]-grid/2),x1=Math.min(width,p[0]+grid/2),y0=Math.max(0,p[1]-grid/2),y1=Math.min(length,p[1]+grid/2)
  return x1>x0&&y1>y0?[x0,y0,x1,y1]:null
}
