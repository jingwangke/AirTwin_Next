import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createServer } from 'vite'

const server=await createServer({server:{middlewareMode:true},optimizeDeps:{noDiscovery:true,include:[]},appType:'custom'})
try {
  const { CAMPUS_BUILDING_HEIGHT_SCALE, campusCameraPose, citySelectionCameraPose, scaleCampusBuildingHeight }=await server.ssrLoadModule('/src/components/scene/CampusView.ts')
  const { contextGeometry, hasGuangzhouContext, loadGuangzhouContext }=await server.ssrLoadModule('/src/components/scene/GuangzhouContext.ts')
  const bounds={originLongitude:113.326,originLatitude:23.137,widthM:2471,lengthM:3071,maxAltitudeM:200}
  assert.equal(hasGuangzhouContext(bounds),true)
  assert.equal(hasGuangzhouContext({...bounds,originLongitude:114}),false)
  const buildings=scaleCampusBuildingHeight(new THREE.Group())
  buildings.updateMatrixWorld()
  assert.equal(CAMPUS_BUILDING_HEIGHT_SCALE,1.2)
  assert.deepEqual(new THREE.Vector3(12,23,100).applyMatrix4(buildings.matrixWorld).toArray(),[12,23,120])
  assert.deepEqual(new THREE.Vector3(12,23,0).applyMatrix4(buildings.matrixWorld).toArray(),[12,23,0])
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
  console.log('Campus overview framing, vertical-only building scale and Guangzhou context isolation passed.')
} finally {
  await server.close()
}
