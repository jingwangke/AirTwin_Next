import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

function source(name) {
  return ts.transpileModule(fs.readFileSync(new URL('../src/api/'+name+'.ts',import.meta.url),'utf8'),
    {compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
}
const url=code=>'data:text/javascript;base64,'+Buffer.from(code).toString('base64')
const limits=JSON.parse(fs.readFileSync(new URL('../../compute/radio_limits.json',import.meta.url),'utf8'))
const radio=url(source('radioResultData').replace(/import limits from .*?;/,'const limits='+JSON.stringify(limits)+';'))
const {flightAt,replanSecond,makeFleetRadioSampler}=await import(url(source('fleetTelemetry')
  .replace("'./replay'",JSON.stringify(url(source('replay')))).replace("'./radioResultData'",JSON.stringify(radio))))

const track={uavId:'UAV1',points:[[0,0,60],[10,0,60],[10,0,60],[0,0,60]],timesSeconds:[10,20,25,35],
  waypointVisits:[{id:'P1',arrivalSeconds:20,departureSeconds:25}]}
assert.equal(flightAt(track,9).phase,'waiting')
assert.equal(flightAt(track,9).speedMps,0)
assert.deepEqual(flightAt(track,15).position,[5,0,60])
assert.equal(flightAt(track,15).speedMps,1)
assert.equal(flightAt(track,20).phase,'inspection')
assert.equal(flightAt(track,22).waypoint,'P1')
assert.equal(flightAt(track,22).speedMps,0)
assert.equal(flightAt(track,25).phase,'flying')
assert.equal(flightAt(track,25).speedMps,1)
assert.equal(flightAt(track,35).phase,'complete')
assert.equal(flightAt(track,35).speedMps,0)
const climbing={uavId:'UAV2',points:[[0,0,60],[6,0,68]],timesSeconds:[0,2]}
assert.equal(flightAt(climbing,1).speedMps,5)
assert.deepEqual(flightAt(climbing,1).position,[3,0,64])
assert.equal(replanSecond(12.9,.5,20),12.5)
assert.equal(replanSecond(20,1,20),19)
assert.equal(replanSecond(0,1,20),1)
assert.equal(replanSecond(0,1,1),null)

const layer=(height,sinr,rss)=>({heightM:height,cellCenters:[[5,5,height],[15,5,height]],sinrDb:sinr,rssDbm:rss})
const sourceGrid={gridResolutionM:10,layers:[layer(60,[8,-2],[-70,-85]),layer(80,[4,null],[-75,null])]}
const sample=makeFleetRadioSampler(sourceGrid,{model:'source-sinr'})
assert.deepEqual(sample([5,5,60],0),{sinr:8,rss:-70})
assert.deepEqual(sample([10,5,60],0),{sinr:-2,rss:-85})
assert.deepEqual(sample([5,5,70],0),{sinr:4,rss:-75})
assert.equal(sample([10,5,70],0),null)
assert.equal(sample([20.1,5,60],0),null)
assert.equal(sample([5,5,81],0),null)
assert.equal(makeFleetRadioSampler({...sourceGrid,layers:[{...sourceGrid.layers[0],cellCenters:[[5,5,60],[15,15,60]]}]}),null)

const single={heightM:60,cellCenters:[[5,5,60]],sinrDb:[4],rssDbm:[-60],sectorPowerW:[[1e-9],[1e-10]]}
const dynamic={gridResolutionM:10,layers:[single],thermalNoisePowerW:1e-10,sectors:[{},{}]}
const fixed=makeFleetRadioSampler(dynamic,{model:'fixed-sector-activity-v1',sectorActivityFactors:[1,0]})
assert.ok(Math.abs(fixed([5,5,60],0).sinr-10)<1e-8)
const scheduled=makeFleetRadioSampler(dynamic,{model:'scheduled-sector-activity-v1',sectorActivitySchedule:[
  {startSeconds:0,factors:[1,0]},{startSeconds:5,factors:[0,1]}]})
assert.equal(scheduled([5,5,60],5).sinr,0)
assert.equal(Math.round(scheduled([5,5,60],6).rss),-70)
console.log('Fleet telemetry checks passed')
