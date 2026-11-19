import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import ts from 'typescript'

const source=await readFile(new URL('../src/api/workbenchHistory.ts',import.meta.url),'utf8')
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText
const {initialProject,initialCalculation,rememberCalculation}=await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)
const data=new Map()
globalThis.localStorage={getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)}
const projects=[{id:'p1',name:'one',owner_id:7},{id:'p2',name:'two',owner_id:7}]
const scenes=[{id:'s1',current_version:3}]
const jobs=[{id:'new',scene_id:'s1',scene_version:3},{id:'viewed',scene_id:'s1',scene_version:1}]
assert.equal(initialCalculation(7,'p1',jobs,scenes).id,'new')
rememberCalculation(7,'p2','viewed')
assert.equal(initialProject(projects),'p2')
assert.equal(initialCalculation(7,'p2',jobs,scenes).id,'viewed')
assert.equal(initialCalculation(7,'p2',jobs,scenes).scene_version,1)
assert.equal(initialCalculation(8,'p2',jobs,scenes).id,'new')
assert.equal(initialCalculation(7,'p1',jobs,scenes).id,'new')
assert.equal(initialCalculation(7,'p2',jobs.slice(0,1),scenes).id,'new')
assert.equal(initialProject(projects.slice(0,1)),'p1')
assert.equal(initialCalculation(7,'p2',jobs,[]),undefined)
assert.equal(initialCalculation(7,'p2',[],scenes),undefined)
assert.equal(initialProject([]),undefined)
globalThis.localStorage={getItem(){throw new Error('Storage denied')},setItem(){throw new Error('Storage denied')}}
assert.doesNotThrow(()=>rememberCalculation(7,'p2','viewed'))
assert.equal(initialProject(projects),'p1')
assert.equal(initialCalculation(7,'p2',jobs,scenes).id,'new')
console.log('14 workbench history checks passed')
