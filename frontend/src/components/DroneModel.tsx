import { defineComponent, onMounted, onScopeDispose, shallowRef, watch } from 'vue'
import * as THREE from 'three'

/** Local decorative model; one canvas, no network assets or scene state. */
export default defineComponent({
  name: 'DroneModel',
  props: { active: Boolean, dragging: Boolean, animated: {type:Boolean,default:true} },
  setup(props) {
    const host = shallowRef<HTMLElement | null>(null)
    const unavailable = shallowRef(false)
    let dispose = () => {}
    let sync = () => {}
    watch(() => props.active, () => sync())
    onMounted(() => {
      const container = host.value!
      let renderer: THREE.WebGLRenderer
      try { renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' }) }
      catch { unavailable.value = true; return }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75))
      renderer.setSize(216, 164, false)
      renderer.outputColorSpace = THREE.SRGBColorSpace
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = 1.25
      container.appendChild(renderer.domElement)
      const scene = new THREE.Scene()
      const camera = new THREE.PerspectiveCamera(32, 216 / 164, .1, 40)
      camera.position.set(3.8, 4.7, 8.7)
      camera.lookAt(0, 0, 0)
      scene.add(new THREE.HemisphereLight(0xe5f5ff, 0x42526b, 3))
      const key = new THREE.DirectionalLight(0xfff5e3, 5)
      key.position.set(-3, 6, 4); scene.add(key)
      const rim = new THREE.DirectionalLight(0x9bd8ed, 2)
      rim.position.set(4, 2, -4); scene.add(rim)
      const frame = new THREE.Group(); scene.add(frame)
      const graphite = new THREE.MeshStandardMaterial({ color: 0x23313d, metalness: .65, roughness: .35 })
      const titanium = new THREE.MeshStandardMaterial({ color: 0x99a7ad, metalness: .7, roughness: .28 })
      const bodyFinish = new THREE.MeshPhysicalMaterial({ color: 0x364e68, metalness: .7, roughness: .34, clearcoat: .38, clearcoatRoughness: .3 })
      const shell = new THREE.MeshPhysicalMaterial({ color: 0x91a9be, metalness: .55, roughness: .3, clearcoat: .38, clearcoatRoughness: .3 })
      const rubber = new THREE.MeshStandardMaterial({ color: 0x101b26, roughness: .65 })
      const cyan = new THREE.MeshStandardMaterial({ color: 0x76f4f0, emissive: 0x22bfc6, emissiveIntensity: .65 })
      const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material, x=0, y=0, z=0, parent: THREE.Object3D=frame) => {
        const object = new THREE.Mesh(geometry, material); object.position.set(x,y,z); parent.add(object); return object
      }
      function panel(w:number,h:number,d:number, material:THREE.Material,x=0,y=0,z=0) {
        const shape = new THREE.Shape()
        const r = Math.min(w,d)*.22
        shape.moveTo(-w/2+r,-d/2); shape.lineTo(w/2-r,-d/2)
        shape.quadraticCurveTo(w/2,-d/2,w/2,-d/2+r); shape.lineTo(w/2,d/2-r)
        shape.quadraticCurveTo(w/2,d/2,w/2-r,d/2); shape.lineTo(-w/2+r,d/2)
        shape.quadraticCurveTo(-w/2,d/2,-w/2,d/2-r); shape.lineTo(-w/2,-d/2+r)
        shape.quadraticCurveTo(-w/2,-d/2,-w/2+r,-d/2)
        const g = new THREE.ExtrudeGeometry(shape,{depth:h,bevelEnabled:true,bevelSegments:3,steps:1,bevelSize:.055,bevelThickness:.045,curveSegments:8})
        g.rotateX(-Math.PI/2); g.translate(0,-h/2,0)
        return mesh(g,material,x,y,z)
      }
      // A continuous lofted shell, rather than stacked primitive blocks.
      function hull(material:THREE.Material, scale:number, y:number) {
        const sections=[[-1.13,.05,.03],[-1.02,.31,.13],[-.7,.49,.22],[-.2,.53,.25],[.36,.48,.21],[.78,.37,.14],[.98,.23,.07],[1.03,.05,.02]]
        const points:number[]=[],indices:number[]=[]
        const count=40
        sections.forEach(([z,w,h])=>{
          for(let i=0;i<count;i++) {
            const angle=i/count*Math.PI*2
            // Broad crown and softened shoulders form a low, aerodynamic body.
            points.push(Math.cos(angle)*w*scale,Math.sin(angle)*h+y,z*scale)
          }
        })
        for(let row=0;row<sections.length-1;row++)for(let j=0;j<count;j++) {
          const a=row*count+j,b=row*count+(j+1)%count,c=a+count,d=b+count
          indices.push(a,c,b,b,c,d)
        }
        const geometry=new THREE.BufferGeometry()
        geometry.setAttribute('position',new THREE.Float32BufferAttribute(points,3));geometry.setIndex(indices);geometry.computeVertexNormals()
        return mesh(geometry,material)
      }
      hull(bodyFinish,1,0)
      // A separate thin battery lid follows the length of the fuselage.
      panel(.69,.055,1.23,shell,0,.223,-.17)
      panel(.045,.018,.23,graphite,0,.299,-.64)
      // Recessed dark top plate keeps the animated marking legible in both themes.
      const badgeY=.296,badgeDepth=.012,badgeBevel=.045
      panel(.58,badgeDepth,.67,graphite,0,badgeY,-.12)
      const label=document.createElement('canvas');label.width=256;label.height=256
      const ctx=label.getContext('2d')!
      ctx.fillStyle='#ffffff';ctx.font='900 224px Arial, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('W',128,137)
      const texture=new THREE.CanvasTexture(label);texture.colorSpace=THREE.SRGBColorSpace
      const markMaterial=new THREE.MeshBasicMaterial({map:texture,color:0x7eefff,transparent:true,depthWrite:false,toneMapped:false})
      const mark=mesh(new THREE.PlaneGeometry(.57,.63),markMaterial,0,badgeY+badgeDepth/2+badgeBevel+.008,-.12);mark.rotation.x=-Math.PI/2
      for(const side of [-1,1]) {
        // Fine seams, rear cooling slots and restrained position lights.
        for(let i=0;i<5;i++)panel(.025,.018,.105,rubber,side*.35,.18,-.65+i*.07)
        panel(.025,.018,.3,cyan,side*.44,.095,.16)
        for(const z of [-.54,.52]) {
          const bolt=mesh(new THREE.CylinderGeometry(.024,.024,.012,12),titanium,side*.28,.3,z)
          bolt.rotation.y=Math.PI/4
        }
      }
      function strut(from:THREE.Vector3,to:THREE.Vector3,radius:number,material:THREE.Material) {
        const delta=to.clone().sub(from)
        const part=mesh(new THREE.CylinderGeometry(radius*.75,radius,delta.length(),12),material)
        part.position.copy(from.clone().add(to).multiplyScalar(.5))
        part.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize())
      }
      const bladeShape=new THREE.Shape()
      bladeShape.moveTo(-.045,.08);bladeShape.bezierCurveTo(-.13,.32,-.15,.64,-.08,.87)
      bladeShape.quadraticCurveTo(-.045,.92,.015,.88);bladeShape.bezierCurveTo(.08,.62,.1,.34,.045,.08);bladeShape.closePath()
      const bladeGeometry=new THREE.ExtrudeGeometry(bladeShape,{depth:.012,bevelEnabled:true,bevelSize:.005,bevelThickness:.003,bevelSegments:2,steps:1,curveSegments:16})
      bladeGeometry.rotateX(-Math.PI/2)
      const blurMaterial=new THREE.MeshBasicMaterial({color:0x7a8995,transparent:true,opacity:.045,side:THREE.DoubleSide,depthWrite:false})
      const rotors:THREE.Group[]=[]
      for(const side of [-1,1])for(const front of [-1,1]) {
        const x=side*(front>0?1.48:1.29),z=front*1.04
        const start=new THREE.Vector3(side*.39,-.03,front*.56),end=new THREE.Vector3(x,.015,z)
        // Swept, flattened arms have a folded hinge and a metallic leading edge.
        const arm=panel(.2,.1,start.distanceTo(end),graphite,(start.x+end.x)/2,-.04,(start.z+end.z)/2)
        arm.rotation.y=Math.atan2(end.x-start.x,end.z-start.z)
        strut(start.clone().add(new THREE.Vector3(0,.055,0)),end.clone().add(new THREE.Vector3(0,.055,0)),.025,titanium)
        const hinge=mesh(new THREE.CylinderGeometry(.13,.13,.14,24),titanium,start.x,0,start.z)
        mesh(new THREE.CylinderGeometry(.095,.095,.15,24),graphite,hinge.position.x,.012,hinge.position.z)
        mesh(new THREE.CylinderGeometry(.17,.15,.19,32),graphite,x,.06,z)
        mesh(new THREE.CylinderGeometry(.165,.165,.03,32),titanium,x,.16,z)
        for(let i=0;i<8;i++) {
          const angle=i*Math.PI/4
          mesh(new THREE.BoxGeometry(.018,.065,.024),rubber,x+Math.cos(angle)*.165,.07,z+Math.sin(angle)*.165)
        }
        const rotor=new THREE.Group();rotor.position.set(x,.2,z);frame.add(rotor);rotors.push(rotor)
        for(let i=0;i<2;i++) {
          const blade=mesh(bladeGeometry,rubber,0,0,0,rotor);blade.rotation.y=i*Math.PI
        }
        mesh(new THREE.CylinderGeometry(.085,.105,.065,24),titanium,x,.23,z)
        const disc=mesh(new THREE.CircleGeometry(.89,48),blurMaterial,x,.205,z);disc.rotation.x=-Math.PI/2
        // Front landing legs extend below the motor; rear feet follow the hull.
        const footX=front>0?x:side*.46,footZ=front>0?z:-.75
        strut(new THREE.Vector3(footX,-.04,footZ),new THREE.Vector3(footX,-.48,footZ+.07),.035,graphite)
        panel(.085,.035,.19,rubber,footX,-.49,footZ+.07)
        panel(.09,.025,.035,cyan,x,.04,z+.15)
      }
      // Suspended camera with two gimbal pivots, a machined barrel and dark glass.
      for(const side of [-1,1])strut(new THREE.Vector3(side*.23,-.08,.62),new THREE.Vector3(side*.23,-.38,.8),.027,titanium)
      panel(.4,.25,.34,graphite,0,-.38,.82)
      for(const side of [-1,1]) {
        const pivot=mesh(new THREE.CylinderGeometry(.065,.065,.045,20),titanium,side*.23,-.37,.82);pivot.rotation.z=Math.PI/2
      }
      const lens=mesh(new THREE.CylinderGeometry(.135,.14,.15,32),titanium,0,-.38,1.04);lens.rotation.x=Math.PI/2
      const glass=new THREE.MeshPhysicalMaterial({color:0x102d41,metalness:.35,roughness:.07,clearcoat:1})
      const optic=mesh(new THREE.CylinderGeometry(.109,.109,.012,32),glass,0,-.38,1.12);optic.rotation.x=Math.PI/2
      const reflection=mesh(new THREE.SphereGeometry(.018,12,8),titanium,-.038,-.34,1.13);reflection.scale.z=.25
      for(const side of [-1,1]) {
        const sensor=mesh(new THREE.CylinderGeometry(.065,.065,.025,24),rubber,side*.22,.015,.96);sensor.rotation.x=Math.PI/2
        const eye=mesh(new THREE.CylinderGeometry(.044,.044,.028,24),glass,side*.22,.015,.978);eye.rotation.x=Math.PI/2
      }
      let raf=0, last=0, elapsed=0, visible=true, disposed=false
      const reduced=window.matchMedia('(prefers-reduced-motion: reduce)')
      // Cool, low-saturation anodized finishes; mechanics and the badge stay graphite.
      const bodyColors=['#364e68','#285851','#554b68','#596574'].map(color=>new THREE.Color(color))
      const shellColors=['#91a9be','#7ea89c','#b1a1bc','#a7afb4'].map(color=>new THREE.Color(color))
      // Warm luminous ink stays distinct from every cool shell finish.
      const markColors=['#ffd24d','#ff8068','#f3fcff'].map(color=>new THREE.Color(color))
      function updateBodyColor() {
        const phase=reduced.matches?0:(elapsed/6)%bodyColors.length
        const index=Math.floor(phase),fraction=phase-index
        const blend=fraction*fraction*(3-2*fraction)
        bodyFinish.color.copy(bodyColors[index]!).lerp(bodyColors[(index+1)%bodyColors.length]!,blend)
        shell.color.copy(shellColors[index]!).lerp(shellColors[(index+1)%shellColors.length]!,blend)
      }
      function updateMarkColor() {
        const phase=reduced.matches?0:(elapsed/2)%markColors.length
        const index=Math.floor(phase),fraction=phase-index
        const blend=fraction*fraction*(3-2*fraction)
        markMaterial.color.copy(markColors[index]!).lerp(markColors[(index+1)%markColors.length]!,blend)
      }
      function render(now:number) {
        raf=0
        if(disposed||!props.active||!visible||document.hidden||unavailable.value)return
        if(now-last>=1000/(props.animated?30:12)) {
          elapsed+=Math.min((now-last)/1000,.2);last=now
          const motion=!reduced.matches&&props.animated
          frame.rotation.set(motion?Math.sin(elapsed*.8)*.009:0, -.2+(motion?Math.sin(elapsed*.4)*.025:0),props.dragging?-.06:motion?Math.sin(elapsed)*.008:0)
          frame.position.y=reduced.matches||!props.animated?0:Math.sin(elapsed*1.3)*.025
          if(!reduced.matches&&props.animated)rotors.forEach((r,i)=>{r.rotation.y=elapsed*30*(i%2?1:-1)})
          updateBodyColor()
          updateMarkColor()
          renderer.render(scene,camera)
        }
        // Header models keep their pose still while the finish and W continue to change.
        if(!reduced.matches)raf=requestAnimationFrame(render)
      }
      sync=()=>{cancelAnimationFrame(raf);raf=0;last=performance.now()-100;if(props.active&&visible&&!document.hidden)raf=requestAnimationFrame(render)}
      const observer=new IntersectionObserver(entries=>{visible=entries[0]?.isIntersecting??false;sync()});observer.observe(container)
      document.addEventListener('visibilitychange',sync);reduced.addEventListener('change',sync)
      const lost=(event:Event)=>{event.preventDefault();cancelAnimationFrame(raf);unavailable.value=true}
      renderer.domElement.addEventListener('webglcontextlost',lost)
      sync()
      dispose=()=>{
        disposed=true;cancelAnimationFrame(raf);observer.disconnect()
        document.removeEventListener('visibilitychange',sync);reduced.removeEventListener('change',sync)
        renderer.domElement.removeEventListener('webglcontextlost',lost)
        scene.traverse(object=>{if(object instanceof THREE.Mesh)object.geometry.dispose()})
        for(const material of [graphite,bodyFinish,titanium,shell,rubber,cyan,markMaterial,glass,blurMaterial])material.dispose()
        texture.dispose();renderer.dispose();renderer.domElement.remove()
      }
    })
    onScopeDispose(()=>dispose())
    return ()=><span ref={host} class="drone-model" aria-hidden="true">{unavailable.value&&<span class="drone-model-fallback">W</span>}</span>
  },
})
