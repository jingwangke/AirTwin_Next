import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import ts from 'typescript'
const source=await readFile(new URL('../src/api/radioReuse.ts',import.meta.url),'utf8')
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ES2022}}).outputText
const {sameRadioOptions:match}=await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)
const base={heightsM:[1.5,20,40],gridResolutionM:25,includeSectorPower:true}
assert.equal(match(base,1.5,25,true),true)
assert.equal(match(base,80,25,true),false)
assert.equal(match(base,20,10,true),false)
assert.equal(match(base,20,25,false),false)
for(const [key,value] of [['samplesPerTx',40000],['maxDepth',3],['seed',42],['unknown',1]])assert.equal(match({...base,[key]:value},20,25,true),false)
assert.equal(match({...base,samplesPerTx:20000,maxDepth:2,seed:41},40,25,true),true)
assert.equal(match({heightsM:[20]},20,10,false),true)
console.log('10 radio reuse checks passed')
