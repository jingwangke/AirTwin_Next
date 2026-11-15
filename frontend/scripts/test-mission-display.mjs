import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

const src=fs.readFileSync(new URL('../src/api/replay.ts',import.meta.url),'utf8')
const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
const {aircraftVisualScale,groupAircraft,isTrackActive,positionAt,waypointVisitTiming}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))
const depot=[200,400,60]
const a={uavId:'UAV1',points:[depot,[210,400,60],depot],timesSeconds:[0,10,20]}
const b={uavId:'UAV2',points:[depot,[220,400,60],depot],timesSeconds:[12,17,22]}
function visibleAt(time) {
  return groupAircraft([a,b].map(t=>({id:t.uavId,position:positionAt(t,time),active:isTrackActive(t,time)})))
}
assert.deepEqual([...visibleAt(0)],[['UAV1',2]])
assert.deepEqual([...visibleAt(15)],[['UAV1',1],['UAV2',1]])
assert.deepEqual([...visibleAt(22)],[['UAV2',2]])
assert.deepEqual(positionAt(b,0),depot)
assert.deepEqual(waypointVisitTiming({...a,waypointVisits:[{id:'P2',arrivalSeconds:10,departureSeconds:12}]},'P2'),{arrival:10,departure:12})
assert.equal(waypointVisitTiming(a,'P2'),undefined)
assert.equal(waypointVisitTiming({...a,waypointVisits:[{id:'P2',arrivalSeconds:12,departureSeconds:10}]},'P2'),undefined)
const pixels=(world,depth)=>world/(2*depth*Math.tan(Math.PI/8))*800
for(const depth of [500,1500,3500]) assert.ok(Math.abs(pixels(aircraftVisualScale(depth,800,45),depth)-40)<.001)
assert.equal(aircraftVisualScale(100000,800,45),240)
const glb=fs.readFileSync(new URL('../public/models/uav/drone.glb',import.meta.url))
assert.equal(glb.toString('ascii',0,4),'glTF')
const mesh=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)))
assert.equal(mesh.nodes.filter(node=>node.name?.startsWith('Rotor_')).length,4)
console.log('Mission display checks passed')
