/** Fit the perspective depth range to the region along the viewing direction.
 * Uses world-space bounds rather than zoom alone, so grazing views also fit. */
export function radioDepthRange(position:{x:number;y:number;z:number},direction:{x:number;y:number;z:number},
    x:number,y:number,width:number,length:number,top:number) {
    const bottom=-1, span=Math.max(width,length,1), h=Math.max(top,0)-bottom;
    const dx=x+width/2-position.x,dy=y+length/2-position.y,dz=bottom+h/2-position.z;
    const center=dx*direction.x+dy*direction.y+dz*direction.z;
    const radius=(Math.abs(direction.x)*width+Math.abs(direction.y)*length+Math.abs(direction.z)*h)/2;
    const padding=Math.max(1,span*.003), minimum=Math.max(.1,span*.0005);
    const near=Math.max(minimum,center-radius-padding);
    return {near,far:Math.max(near+1,center+radius+padding)};
}
