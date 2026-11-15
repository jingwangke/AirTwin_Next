import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createServer } from 'vite'

const server=await createServer({server:{middlewareMode:true},optimizeDeps:{noDiscovery:true,include:[]},appType:'custom'})
try {
  const { CAMPUS_BUILDING_HEIGHT_SCALE, campusCameraPose, scaleCampusBuildingHeight }=await server.ssrLoadModule('/src/components/scene/CampusView.ts')
  const { contextGeometry, hasGuangzhouContext }=await server.ssrLoadModule('/src/components/scene/GuangzhouContext.ts')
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
  console.log('Campus overview framing, vertical-only building scale and Guangzhou context isolation passed.')
} finally {
  await server.close()
}
