import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

const source=fs.readFileSync(new URL('../src/api/mapLabelLayout.ts',import.meta.url),'utf8')
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
const {stationShortLabels,placeMapLabels}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))

assert.deepEqual(stationShortLabels(['五山站','SCUT-Wushan-BS2','SCUT-Wushan-bs1','另一个-BS2','']),['BS3','BS2','BS1','BS4','BS5'])
const station={x:70,y:38,width:34,height:16,priority:0}
const point={...station,width:28,priority:1}
const uav={...station,width:44,priority:3}
let positions=placeMapLabels([station,point,uav],140,80)
assert.deepEqual(positions.get(2),{x:70,y:38})
assert.equal(positions.has(0),false)
assert.equal(positions.has(1),false)
positions=placeMapLabels([station,{...point,x:114},uav,{...point,x:0,y:0}],140,80)
assert.equal(positions.has(1),true)
assert.equal(positions.has(3),false)
const nudged=placeMapLabels([{...station,y:62},{...uav,y:62}],140,80)
assert.deepEqual(nudged.get(0),{x:70,y:37})
assert.deepEqual(placeMapLabels([{...station,y:62},uav],140,80).get(0),{x:70,y:62})
console.log('Map label layout checks passed')
