import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createServer } from 'vite'

const server=await createServer({server:{middlewareMode:true},optimizeDeps:{noDiscovery:true,include:[]},appType:'custom'})
try {
  const { CAMPUS_BUILDING_HEIGHT_SCALE, campusCameraPose, citySelectionCameraPose, createCampusBackdrop, createCampusGroundGrid, scaleCampusBuildingHeight }=await server.ssrLoadModule('/src/components/scene/CampusView.ts')
  const { createStationTowers }=await server.ssrLoadModule('/src/components/scene/StationTower.ts')
  const { renderMapLabels }=await server.ssrLoadModule('/src/components/scene/MapLabels.ts')
  const { contextGeometry, hasGuangzhouContext, loadGuangzhouContext }=await server.ssrLoadModule('/src/components/scene/GuangzhouContext.ts')
  const bounds={originLongitude:113.326,originLatitude:23.137,widthM:2471,lengthM:3071,maxAltitudeM:200}
  assert.equal(hasGuangzhouContext(bounds),true)
  assert.equal(hasGuangzhouContext({...bounds,originLongitude:114}),false)
  const buildings=scaleCampusBuildingHeight(new THREE.Group())
  buildings.updateMatrixWorld()
  assert.equal(CAMPUS_BUILDING_HEIGHT_SCALE,1.2)
  assert.deepEqual(new THREE.Vector3(12,23,100).applyMatrix4(buildings.matrixWorld).toArray(),[12,23,120])
  assert.deepEqual(new THREE.Vector3(12,23,0).applyMatrix4(buildings.matrixWorld).toArray(),[12,23,0])
  const backdrop=createCampusBackdrop(720)
  for(const [dark,colors] of [[false,[0xb8cde0,0xdce6f0,0xcbd5e1,0xd5dfe8]],[true,[0x0b1324,0x162238,0x0f172a,0x334155]]]) {
    backdrop.setTheme(dark)
    const {sky,horizon,ground}=backdrop.mesh.material.uniforms
    assert.deepEqual([sky.value,horizon.value,ground.value,backdrop.buildings.color].map(c=>c.getHex()),colors)
  }
  backdrop.dispose()
  const grid=createCampusGroundGrid(720,580)
  const gridSegments=group=>Array.from(group.geometry.attributes.position.array,v=>Number(v.toFixed(2)))
  assert.deepEqual(gridSegments(grid.root.children[1]),[0,0,.05,0,580,.05,500,0,.05,500,580,.05,0,0,.05,720,0,.05,0,500,.05,720,500,.05])
  assert.deepEqual(gridSegments(grid.root.children[0]).slice(0,6),[100,0,.05,100,580,.05])
  assert.equal(grid.root.children[0].geometry.attributes.position.count,20)
  grid.setTheme(true)
  assert.equal(grid.root.children[1].material.color.getHex(),0x38bdf8)
  let gridDisposals=0
  for(const line of grid.root.children)for(const resource of [line.geometry,line.material])
    resource.addEventListener('dispose',()=>gridDisposals++)
  grid.dispose()
  assert.equal(gridDisposals,4)

  const towers=createStationTowers(4800)
  const tower=towers.add({xM:170,yM:230,heightM:35,sectors:[{}, {azimuthDeg:NaN}, {pattern:'OMNI',azimuthDeg:0},
    ...[0,90,180,270].map(azimuthDeg=>({pattern:'SECTOR',azimuthDeg}))]})
  assert.deepEqual(tower.root.position.toArray(),[170,230,0])
  assert.deepEqual(tower.node.getWorldPosition(new THREE.Vector3()).toArray(),[170,230,35])
  assert.equal(tower.mast.position.z,17.5)
  assert.equal(tower.mast.scale.z,35)
  assert.equal(tower.sectors.children.length,4)
  for (const [i,[x,y]] of [[170,285],[225,230],[170,175],[115,230]].entries()) {
    const wedge=tower.sectors.children[i]
    assert.deepEqual(wedge.localToWorld(new THREE.Vector3(55,0,0)).toArray().map(Math.round),[x,y,35])
    assert.equal(wedge.material.opacity,.26)
  }
  const ray=new THREE.Raycaster(new THREE.Vector3(170,230,100),new THREE.Vector3(0,0,-1))
  assert.equal(ray.intersectObjects([tower.node,tower.mast],false)[0].object,tower.node)
  const labelCamera=new THREE.PerspectiveCamera(50,1,.1,1000)
  labelCamera.position.set(170,130,35);labelCamera.lookAt(170,230,35);labelCamera.updateMatrixWorld()
  const element={textContent:'BS1',style:{},classList:{contains:className=>className==='station-label'}}
  const labels=[{element,object:tower.node,priority:0,offsetY:8,enabled:()=>tower.root.visible}]
  renderMapLabels(labels,labelCamera,600,600)
  assert.equal(element.hidden,false)
  tower.root.visible=false
  renderMapLabels(labels,labelCamera,600,600)
  assert.equal(element.hidden,true,'Draft replacement hides the original antenna label')
  const resources=new Set()
  tower.root.traverse(object=>{if(object.isMesh||object.isLineSegments){resources.add(object.geometry);resources.add(object.material)}})
  assert.equal(resources.size,8)
  const disposals=[]
  for(const resource of resources)resource.addEventListener('dispose',()=>disposals.push(resource))
  towers.dispose()
  assert.equal(disposals.length,resources.size)
  assert.deepEqual(new Set(disposals),resources)
  for (const aspect of [.65,1,1.6,2.4]) {
    const {target,position}=campusCameraPose(2471,3071,95*CAMPUS_BUILDING_HEIGHT_SCALE,450,aspect,50,'overview',true)
    const camera=new THREE.PerspectiveCamera(50,aspect,.1,20000)
    camera.up.set(0,0,1);camera.position.copy(position);camera.lookAt(target);camera.updateMatrixWorld()
    for (const x of [0,2471]) for (const y of [0,3071]) for (const z of [0,450]) {
      const p=new THREE.Vector3(x,y,z).project(camera)
      assert.ok(Math.abs(p.x)<=.880001&&Math.abs(p.y)<=.880001,'Whole simulation fits in overview')
    }
  }
  // Geographic selection must show all four corners north-up, for the entire
  // city and a small offset region, without changing the simulation frame.
  for(const aspect of [.65,1,2.4])for(const [w,l,x,y] of [[111559,151930,0,0],[600,450,12000,19000]]) {
    const {target,position}=citySelectionCameraPose(w,l,aspect,50,x,y)
    const camera=new THREE.PerspectiveCamera(50,aspect,.1,1000000)
    camera.up.set(0,0,1);camera.position.copy(position);camera.lookAt(target);camera.updateMatrixWorld()
    for(const px of [x,x+w])for(const py of [y,y+l]) {
      const p=new THREE.Vector3(px,py,0).project(camera)
      assert.ok(Math.abs(p.x)<.83&&Math.abs(p.y)<.83,'City selection frame fits')
    }
    assert.ok(new THREE.Vector3(target.x,target.y+100,0).project(camera).y>0,'North points up')
  }
  // A crossing building with no vertex inside the bounds must still be excluded.
  const points=[-5,200,5,2500,200,5,-5,260,5,-25,30,5,-13,30,5,-14,50,5]
  const faces=[0,1,2,3,4,5]
  const bytes=new ArrayBuffer(16+points.length*4+faces.length*4)
  new Uint8Array(bytes).set(new TextEncoder().encode('ATPNRM1'))
  const header=new DataView(bytes)
  header.setUint32(8,points.length/3,true);header.setUint32(12,faces.length,true)
  new Float32Array(bytes,16,points.length).set(points)
  new Uint32Array(bytes,16+points.length*4,faces.length).set(faces)
  const mesh=contextGeometry(bytes,bounds,new THREE.Vector2(1,1),new THREE.Vector2(0,0))
  assert.deepEqual(Array.from(mesh.index.array),[3,4,5])
  mesh.dispose()
  // Zoomed geographic selection must fetch detailed nearby tiles, rather than
  // the coarse whole-city overview. Keep the original map coordinate origin.
  let overviewCalls=0;const fetched=[];const loaded=[]
  const tileBounds={...bounds,widthM:130000,lengthM:20000}
  const map={name:'synthetic',indexed:true,
    manifest:{version:2,origin_wgs84:[bounds.originLongitude,bounds.originLatitude],
      meters_per_longitude_degree:111320*Math.cos(bounds.originLatitude*Math.PI/180),meters_per_latitude_degree:111320,
      tiles:Array.from({length:120},(_,i)=>({id:`${i}_0`,bounds_m:[i*1000,0,i*1000+1000,1000]}))},
    overview:async()=>{overviewCalls++;return bytes.slice(0)},
    tile:async id=>{fetched.push(id);return bytes.slice(0)}}
  const savedRaf=globalThis.requestAnimationFrame
  globalThis.requestAnimationFrame=callback=>{queueMicrotask(()=>callback(0));return 1}
  try {
    const signal=new AbortController().signal
    await loadGuangzhouContext(tileBounds,signal,g=>loaded.push(g),map,true,true)
    assert.equal(overviewCalls,1)
    assert.equal(fetched.length,0)
    await loadGuangzhouContext(tileBounds,signal,g=>loaded.push(g),map,true,false,
      {westM:60000,southM:0,eastM:62000,northM:1000})
    assert.equal(overviewCalls,1,'Focused preview must not reuse city proxy geometry')
    assert.ok(fetched.length>0&&fetched.length<12,'Only nearby detail tiles requested')
    assert.ok(fetched.includes('60_0')&&!fetched.includes('0_0'))
  } finally {globalThis.requestAnimationFrame=savedRaf;loaded.forEach(g=>g.dispose())}
  console.log('Campus framing, building scale, palettes, ENU grid, station sectors and picking, labels and Guangzhou context isolation passed.')
} finally {
  await server.close()
}
