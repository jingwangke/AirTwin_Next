import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

function source(name) {
  return ts.transpileModule(fs.readFileSync(new URL('../src/api/'+name+'.ts',import.meta.url),'utf8'),
    {compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
}
const moduleUrl=code=>'data:text/javascript;base64,'+Buffer.from(code).toString('base64')
const {continuation}=await import(moduleUrl(source('fleetContinuation').replace("'./replay'",JSON.stringify(moduleUrl(source('replay'))))))
const input={presenceMode:'mission-active',timeStepSeconds:1,altitudeLayersM:[60],unassignedWaypoints:[{}],tasks:[
  {uavId:'UAV1',start:[0,0,60],goal:[0,0,60],earliestDepartureSeconds:0,waypoints:[]},
  {uavId:'UAV2',start:[10,0,60],goal:[10,0,60],earliestDepartureSeconds:15,waypoints:[]},
]}
const result={paths:[
  {uavId:'UAV1',points:[[0,0,60],[10,0,60],[10,0,60],[0,0,60]],timesSeconds:[0,5,10,20],
   waypointVisits:[{id:'P1',position:[2,0,60],arrivalSeconds:1,departureSeconds:2},{id:'P2',position:[10,0,60],arrivalSeconds:5,departureSeconds:10}]},
  {uavId:'UAV2',points:[[10,0,60],[20,0,60],[10,0,60]],timesSeconds:[15,20,25],waypointVisits:[]},
]}
const next=continuation(input,result,7)
assert.deepEqual(next.tasks[0].start,[10,0,60])
assert.deepEqual(next.tasks[0].waypoints,[{id:'P2',position:[10,0,60],dwellSeconds:3}])
assert.equal(next.tasks[0].earliestDepartureSeconds,7)
assert.equal(next.tasks[1].earliestDepartureSeconds,15)
assert.equal(next.unassignedWaypoints,undefined)
assert.deepEqual(continuation(input,result,12).tasks[0].start,[8,0,60])
assert.deepEqual(continuation(input,result,21).tasks.map(t=>t.uavId),['UAV2'])
assert.throws(()=>continuation(input,result,25),/已完成/)
assert.throws(()=>continuation(input,result,7.5),/整数倍/)
const auto={...input,autoDepotHeightM:60,tasks:input.tasks.map(({uavId,earliestDepartureSeconds})=>({uavId,earliestDepartureSeconds}))}
const withDepot={...result,taskAssignments:input.tasks.map(({uavId,goal})=>({uavId,goal}))}
const continued=continuation(auto,withDepot,7)
assert.equal(continued.autoDepotHeightM,undefined)
assert.deepEqual(continued.tasks.map(t=>t.goal),input.tasks.map(t=>t.goal))
assert.throws(()=>continuation(auto,result,7),/缺少返航基地/)
console.log('Fleet continuation: manual and automatic depots passed')
