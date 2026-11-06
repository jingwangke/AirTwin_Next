import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
const limits=JSON.parse(await readFile(new URL('../../compute/radio_limits.json',import.meta.url),'utf8'))
const source=(await readFile(new URL('../src/api/radioPreflight.ts',import.meta.url),'utf8')).replace("import limits from '../../../compute/radio_limits.json'",`const limits=${JSON.stringify(limits)}`)
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText
const {radioPreflight}=await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)
const scene={bounds:{widthM:1500,lengthM:2600,maxAltitudeM:200},baseStations:[{sectors:[{}]}]}
let checks=0
function check(fn){fn();checks++}
check(()=>assert.equal(radioPreflight(scene,'20,40','10',true).cells,78000))
check(()=>assert.equal(radioPreflight(scene,'20,40','25',true).cells,12480))
check(()=>assert.equal(radioPreflight(scene,'20,40','25',true).error,null))
check(()=>{const r=radioPreflight(scene,'20,40','10',true);assert.equal(r.error,null);assert.ok(r.warning)})
check(()=>{const s={...scene,baseStations:[{sectors:Array(15).fill({})}]};const r=radioPreflight(s,'20,40','25',true);assert.equal(r.powerValues,187200);assert.equal(r.error,null);assert.ok(r.warning)})
check(()=>{const s={...scene,bounds:{widthM:2471,lengthM:3071,maxAltitudeM:200},baseStations:[{sectors:Array(21).fill({})}]};const r=radioPreflight(s,'20,40','25',true);assert.equal(r.cells,24354);assert.equal(r.powerValues,511434);assert.equal(r.error,null);assert.ok(r.warning);const big=radioPreflight(s,'20,40','15',true);assert.ok(big.error);assert.equal(radioPreflight(s,'20,40',String(big.suggested),true).error,null)})
check(()=>assert.equal(radioPreflight({...scene,baseStations:[{sectors:Array(15).fill({})}]},'20,40','25',false).error,null))
for(const heights of ['', '20,20','NaN','201','0','1,2,3,4,5,6'])check(()=>assert.throws(()=>radioPreflight(scene,heights,'25',true)))
for(const grid of ['', '0','1001','Infinity'])check(()=>assert.throws(()=>radioPreflight(scene,'20',grid,true)))
check(()=>assert.equal(radioPreflight({...scene,bounds:{widthM:1000,lengthM:1000,maxAltitudeM:100}},'20,40','10',true).error,null))
check(()=>assert.equal(radioPreflight({...scene,bounds:{widthM:1001,lengthM:1000,maxAltitudeM:100}},'20,40','10',true).cells,20200))
check(()=>assert.throws(()=>radioPreflight({...scene,baseStations:[]},'20','25',true)))
console.log(`${checks} radio preflight checks passed`)
