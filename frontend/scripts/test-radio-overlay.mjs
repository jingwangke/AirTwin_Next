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
// Exercise the exact color conversion used by the overlay, including color space.
const overlay=await readFile(new URL('../src/components/RadioOverlay.tsx',import.meta.url),'utf8')
const expression=overlay.match(/color\.setHSL\((.+)\)/)?.[0]
assert.ok(expression,'Overlay must use numeric HSL rather than unsupported CSS syntax')
const convert=new Function('THREE','value','low','high',`const color=new THREE.Color(); ${expression.replace(/\b(low|high)\.value/g, '$1')}; return color`)
for(const [value,hue] of [[-120,240],[-80,120],[-40,0],[-140,240],[-20,0]]) {
  const actual=convert(THREE,value,-120,-40)
  const expected=new THREE.Color().setStyle(`hsl(${hue},65%,48%)`)
  assert.ok(actual.toArray().every((v,i)=>Math.abs(v-expected.toArray()[i])<1e-10))
  assert.notDeepEqual(actual.toArray(),[1,1,1])
}
console.log('5 radio overlay color regression checks passed')
