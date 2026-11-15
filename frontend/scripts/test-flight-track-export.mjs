import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

const code=fs.readFileSync(new URL('../src/api/spring.ts',import.meta.url),'utf8')
const js=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
const { login, springJobExport }=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))
const signal=new AbortController().signal
globalThis.fetch=async()=>Response.json({code:200,token:'test-token'})
await login('test','test','', '')

for(const [format,type] of [['xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],['csv','text/csv;charset=UTF-8'],['json','application/json']]){
  globalThis.fetch=async(path,request)=>{
    const url=new URL(path,'http://localhost')
    assert.equal(url.pathname,'/spring/airtwin/projects/a%2Fb/jobs/job/export')
    assert.equal(url.searchParams.get('format'),format)
    assert.equal(url.searchParams.get('sheets'),format==='xlsx'?'summary,tracks':null)
    assert.equal(request.headers.Authorization,'Bearer test-token')
    assert.equal(request.signal,signal)
    return new Response('result',{headers:{'Content-Type':type,'Content-Disposition':`attachment; filename=test.${format}`}})
  }
  assert.equal(await (await springJobExport('a/b','job',format,['summary','tracks'],signal)).text(),'result')
}
globalThis.fetch=async()=>Response.json({code:403,msg:'没有权限'})
await assert.rejects(springJobExport('p','job','json',[],signal),{code:403,message:'没有权限'})
console.log('All export formats use the authorized download endpoint')
