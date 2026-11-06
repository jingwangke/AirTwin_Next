import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import ts from 'typescript'
const source=await readFile(new URL('../src/api/buildingGeometry.ts',import.meta.url),'utf8')
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText
const {buildingGeometry}=await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)
const document={bounds:{originLongitude:113,originLatitude:23,widthM:100,lengthM:100,maxAltitudeM:200},geometrySettings:{inputCoordinates:'LOCAL_ENU',heightField:'Height'},baseStations:[]}
const ring=[[10,10],[30,10],[30,30],[10,30],[10,10]],hole=[[15,15],[15,20],[20,20],[20,15],[15,15]]
const payload=(coordinates=[ring],type='Polygon',height=18)=>({type:'FeatureCollection',features:[{properties:{Height:height},geometry:{type,coordinates}}]})
let checks=0
const check=fn=>{fn();checks++}
check(()=>assert.equal(buildingGeometry(payload(),document)[0].height,18))
check(()=>assert.deepEqual(buildingGeometry(payload(),document)[0].rings[0],ring))
check(()=>assert.equal(buildingGeometry(payload([ring,hole]),document)[0].rings.length,2))
check(()=>assert.equal(buildingGeometry(payload([[ring],[ring]],'MultiPolygon'),document).length,2))
check(()=>assert.throws(()=>buildingGeometry(payload([ring],'Polygon','18'),document),/高度无效/))
check(()=>assert.throws(()=>buildingGeometry(payload([ring],'Polygon',0),document),/高度无效/))
check(()=>assert.throws(()=>buildingGeometry(payload([ring.slice(0,-1)]),document),/未闭合/))
check(()=>assert.throws(()=>buildingGeometry(payload([ring.map(([x,y])=>[x+200,y])]),document),/超出区域/))
check(()=>assert.throws(()=>buildingGeometry(payload([ring],'LineString'),document),/Polygon/))
check(()=>assert.throws(()=>buildingGeometry({},document),/FeatureCollection/))
check(()=>assert.equal(buildingGeometry({type:'FeatureCollection',features:[]},document).length,0))
check(()=>{const scale=111320*Math.cos(23*Math.PI/180),geo=ring.map(([x,y])=>[113+x/scale,23+y/111320]);const buildings=buildingGeometry(payload([geo]),{...document,geometrySettings:{inputCoordinates:'WGS84',heightField:'Height'}});assert.ok(Math.abs(buildings[0].rings[0][0][0]-10)<1e-6);assert.ok(Math.abs(buildings[0].rings[0][0][1]-10)<1e-6)})
console.log(`${checks} building geometry checks passed`)
if(process.argv[2]) {
  const data=JSON.parse((await readFile(process.argv[2],'utf8')).replace(/^\uFEFF/,''))
  let west=Infinity,south=Infinity,east=-Infinity,north=-Infinity
  const visit=a=>{if(typeof a[0]==='number'){west=Math.min(west,a[0]);east=Math.max(east,a[0]);south=Math.min(south,a[1]);north=Math.max(north,a[1])}else a.forEach(visit)}
  data.features.forEach(f=>visit(f.geometry.coordinates))
  const scale=111320*Math.cos(south*Math.PI/180)
  const scene={...document,bounds:{...document.bounds,originLongitude:west,originLatitude:south,widthM:(east-west)*scale+1,lengthM:(north-south)*111320+1},geometrySettings:{inputCoordinates:'WGS84',heightField:process.argv[3]??'Height'}}
  const buildings=buildingGeometry(data,scene)
  const THREE=await import('three')
  let triangles=0
  for(const b of buildings){const shape=new THREE.Shape(b.rings[0].map(p=>new THREE.Vector2(...p)));shape.holes=b.rings.slice(1).map(r=>new THREE.Path(r.map(p=>new THREE.Vector2(...p))));const mesh=new THREE.ExtrudeGeometry(shape,{depth:b.height,bevelEnabled:false,steps:1});const positions=mesh.getAttribute('position');assert.ok([...positions.array].every(Number.isFinite));triangles+=positions.count/3;mesh.dispose()}
  console.log(`Real building file verified: ${data.features.length} features, ${buildings.length} solids, ${triangles} triangles`)
}
