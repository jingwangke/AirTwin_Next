import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import ts from 'typescript'
import * as THREE from 'three'
const source=await readFile(new URL('../src/api/radioOverlayGeometry.ts',import.meta.url),'utf8')
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ES2022}}).outputText
const {overlayFits,clippedCell}=await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)
const data=p=>({gridResolutionM:57,layers:[{heightM:20,cellCenters:[p]}]})
assert.equal(overlayFits(data([2480,3080,20]),2471,3071),true)
assert.equal(overlayFits(data([2600,3080,20]),2471,3071),false)
assert.equal(overlayFits(data([20,20,40]),2471,3071),false)
assert.equal(overlayFits(data([-40,20,20]),2471,3071),false)
assert.deepEqual(clippedCell([2480,3080,20],57,2471,3071),[2451.5,3051.5,2471,3071])
assert.deepEqual(clippedCell([10,10,20],57,2471,3071),[0,0,38.5,38.5])
assert.equal(clippedCell([2600,3080,20],57,2471,3071),null)
console.log('7 radio overlay geometry checks passed')
const gridSource=await readFile(new URL('../src/api/radioSliceGrid.ts',import.meta.url),'utf8')
const gridJs=ts.transpileModule(gridSource,{compilerOptions:{module:ts.ModuleKind.ES2022}}).outputText
const {radioSliceGrid,RADIO_SLICE_LIFT_M}=await import(`data:text/javascript;base64,${Buffer.from(gridJs).toString('base64')}`)
const slice=radioSliceGrid([[15,15,10],[5,5,10],[15,5,10],[5,15,10]],10,17,18)
assert.deepEqual([slice.x0,slice.y0,slice.x1,slice.y1],[0,0,17,18])
assert.deepEqual([...slice.indices],[1,2,3,0])
assert.deepEqual(slice.uv(17,18),[.85,.9])
assert.equal(slice.sampleAt(17,18),0)
assert.equal(slice.sampleAt(12,3),2)
assert.equal(slice.sampleAt(3,12),3)
assert.equal(slice.sampleAt(17.1,18),undefined)
assert.equal(radioSliceGrid([[5,5,10],[5,5,10]],10,17,18),null)
assert.equal(radioSliceGrid([[15,15,10]],10,20,20).sampleAt(20,20),0)
assert.ok(RADIO_SLICE_LIFT_M>0&&RADIO_SLICE_LIFT_M<=.2)
console.log('Radio slice texture bounds, sample lookup and coplanar separation checks passed')
// The scene and the legend share this palette. Check the actual CSS colors
// against Three.js' parser rather than requiring an implementation-specific API.
const metricsSource=await readFile(new URL('../src/api/radioMetrics.ts',import.meta.url),'utf8')
const metricsJs=ts.transpileModule(metricsSource,{compilerOptions:{module:ts.ModuleKind.ES2022}}).outputText
const {radioColor,radioRampColor,radioMetricRatio,darkRiskColors}=await import(`data:text/javascript;base64,${Buffer.from(metricsJs).toString('base64')}`)
for(const [value,hue] of [[-120,240],[-80,120],[-40,0],[-140,240],[-20,0]]) {
  const actual=new THREE.Color().setStyle(radioColor('rssDbm',value))
  const expected=new THREE.Color().setStyle(`hsl(${hue},65%,48%)`)
  assert.ok(actual.toArray().every((v,i)=>Math.abs(v-expected.toArray()[i])<1e-10))
  assert.notDeepEqual(actual.toArray(),[1,1,1])
  assert.equal(radioColor('rssDbm',value,true),radioRampColor(radioMetricRatio('rssDbm',value),true))
  const dark=new THREE.Color().setStyle(radioColor('rssDbm',value,true))
  assert.notDeepEqual(dark.toArray(),actual.toArray())
  assert.notDeepEqual(dark.toArray(),[1,1,1])
}
assert.deepEqual([0,1,2].map(v=>radioColor('communicationRisk',v,true)),[...darkRiskColors])
console.log('Light and dark radio palette checks passed')
