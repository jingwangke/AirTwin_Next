import { Vector3, type Camera, type Object3D } from 'three'
import { placeMapLabels, type LabelAnchor } from '../../api/mapLabelLayout'

export interface MapLabel {
  element:HTMLElement
  object:Object3D
  priority:number
  offsetY:number
  enabled?:()=>boolean
}

export function renderMapLabels(labels:Iterable<MapLabel>,camera:Camera,width:number,height:number) {
  const point=new Vector3(), visible:MapLabel[]=[],anchors:LabelAnchor[]=[]
  for(const label of labels){
    const {element,object,enabled}=label
    if(!object.visible||enabled?.()===false){element.hidden=true;continue}
    object.getWorldPosition(point).project(camera)
    if(Math.abs(point.x)>1||Math.abs(point.y)>1||Math.abs(point.z)>1){element.hidden=true;continue}
    const text=element.textContent??''
    const aircraft=label.priority===3
    const textWidth=[...text].reduce((sum,char)=>sum+(char.charCodeAt(0)>255?15:aircraft?10:9),0)
    visible.push(label)
    const station=element.classList.contains('station-label')
    anchors.push({x:(point.x*.5+.5)*width,y:(-.5*point.y+.5)*height-label.offsetY,
      width:textWidth+(station?24:14),height:aircraft?25:23,priority:label.priority})
  }
  const positions=placeMapLabels(anchors,width,height)
  visible.forEach(({element},i)=>{
    const pos=positions.get(i)
    element.hidden=!pos
    if(pos)element.style.transform=`translate(${pos.x}px,${pos.y}px) translate(-50%,-100%)`
  })
}
