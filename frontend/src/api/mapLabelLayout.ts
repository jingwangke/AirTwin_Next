export function stationShortLabels(names:readonly string[]) {
  const reserved=new Set<string>()
  const labels=names.map(name=>{
    const suffix=name.trim().match(/(?:^|[-_\s])(BS\d+)$/i)?.[1].toUpperCase()
    if(!suffix||reserved.has(suffix))return ''
    reserved.add(suffix)
    return suffix
  })
  let next=1
  return labels.map(label=>{
    if(label)return label
    while(reserved.has('BS'+next))next++
    return 'BS'+next++
  })
}

export type LabelAnchor={x:number;y:number;width:number;height:number;priority:number}

/** Labels can move a little or disappear at dense zoom levels; anchors stay fixed. */
export function placeMapLabels(anchors:readonly LabelAnchor[],width:number,height:number) {
  const occupied:{left:number;top:number;right:number;bottom:number}[]=[]
  const positions=new Map<number,{x:number;y:number}>()
  const offsets=[[0,0],[0,-25],[-12,0],[12,0]]
  const ranked=anchors.map((a,i)=>({a,i})).sort((a,b)=>b.a.priority-a.a.priority)
  for(const {a,i} of ranked)for(const [dx,dy] of offsets){
    const x=a.x+dx,y=a.y+dy
    const box={left:x-a.width/2,top:y-a.height,right:x+a.width/2,bottom:y}
    if(box.left<2||box.top<2||box.right>width-2||box.bottom>height-2)continue
    if(occupied.some(b=>box.left<b.right+3&&box.right>b.left-3&&box.top<b.bottom+2&&box.bottom>b.top-2))continue
    occupied.push(box);positions.set(i,{x,y});break
  }
  return positions
}
