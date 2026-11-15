import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

async function load(name) {
    const code=ts.transpileModule(fs.readFileSync(new URL('../src/api/'+name+'.ts',import.meta.url),'utf8'),
        {compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
    return import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))
}
const {surfaceFaces,clipSurfaceTriangle,surfaceReliefSpan}=await load('radioSurfaceGeometry')
const {radioMetricRatio,radioSurfaceRatio,radioColor}=await load('radioMetrics')
const {fillRssForDisplay}=await load('radioDisplay')
const points=[[5,5,60],[15,5,60],[5,15,60],[15,15,60]]
assert.deepEqual([...surfaceFaces(points,[-90,-80,-70,-60],10,false)].map(face=>face.map(v=>v[2])),[[0,1,3],[0,3,2]])
const hole=[...surfaceFaces(points,[-90,null,-70,-60],10,false)]
assert.equal(hole.length,6)
assert.ok(hole.every(face=>face.every(v=>v[2]===face[0][2]&&v[2]!==1)))
const steps=[...surfaceFaces(points,[0,1,2,null],10,true)]
assert.equal(steps.length,6)
assert.ok(steps.every(face=>face.every(v=>v[2]===face[0][2])))
assert.ok(radioMetricRatio('rssDbm',-45)>radioMetricRatio('rssDbm',-85))
assert.equal(radioMetricRatio('interferencePowerW',0),0)
assert.equal(radioMetricRatio('communicationRisk',2),1)
const relief=surfaceReliefSpan(2471,3071,25)
assert.equal(relief,250)
assert.equal(surfaceReliefSpan(100,80,25),15)
// Saturated colors must no longer flatten high RSS into the same surface height.
assert.equal(radioColor('rssDbm',-39),radioColor('rssDbm',-28))
assert.ok(relief*(radioSurfaceRatio('rssDbm',-28)-radioSurfaceRatio('rssDbm',-39))>20)
for(const metric of ['rssDbm','sinrDb','interferencePowerW']) {
    const levels=metric==='interferencePowerW'?[0,1e-18,1e-12,1e-8,1e-5,1]:[-150,-110,-60,-39,-28,0,100]
    const ratios=levels.map(v=>radioSurfaceRatio(metric,v))
    assert.ok(ratios.every((r,i)=>r>=0&&r<=1&&(!i||r>ratios[i-1])))
}
assert.equal(radioSurfaceRatio('interferencePowerW',0),0)
assert.deepEqual([0,1,2].map(v=>radioSurfaceRatio('communicationRisk',v)),[0,.5,1])
assert.deepEqual([...surfaceFaces(points,[null,null,null,null],10,false)],[])
const raw=Object.freeze([-80,null,-100,null]);
const shown=fillRssForDisplay(points,raw,10,-120)
assert.deepEqual(shown,[-80,-90,-100,-90])
assert.deepEqual(raw,[-80,null,-100,null])
assert.deepEqual(fillRssForDisplay(points,[-80,null,null,null],10,-120),[-80,-120,-120,-120])
const strip=Array.from({length:8},(_,i)=>[i*10,0]).concat(Array.from({length:8},(_,i)=>[i*10,10]))
const first=strip.map(([x])=>x===0?-80:null)
assert.deepEqual(fillRssForDisplay(strip,first,10,-120).slice(0,8),[-80,-80,-80,-80,-120,-120,-120,-120])
const extended=[...surfaceFaces(points,shown,10,false,true)]
assert.equal(extended.length,18)
assert.equal(extended.reduce((area,[[ax,ay],[bx,by],[cx,cy]])=>area+Math.abs((bx-ax)*(cy-ay)-(by-ay)*(cx-ax))/2,0),400)
const clipped=clipSurfaceTriangle([[-2,1,0,0,0,0,0],[2,1,4,1,0,0,1],[2,3,4,1,0,0,2]],10,10)
assert.equal(clipped.length,2)
assert.ok(clipped.flat().every(([x,y])=>x>=0&&x<=10&&y>=0&&y<=10))
assert.ok(clipped.flat().some(([x,y,z,r])=>x===0&&y===1&&z===2&&r===.5))
assert.deepEqual(clipSurfaceTriangle([[-2,0,0,0,0,0,0],[-1,0,0,0,0,0,1],[-1,3,0,0,0,0,2]],10,10),[])
console.log('Radio surface and boundary clipping checks passed')
