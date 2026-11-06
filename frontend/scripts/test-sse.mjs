import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import ts from 'typescript'
const source=await readFile(new URL('../src/api/spring.ts',import.meta.url),'utf8')
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ES2022}}).outputText
const api=await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)
let signedOut=0
globalThis.window={dispatchEvent:()=>signedOut++}
globalThis.fetch=async()=>new Response(JSON.stringify({code:200,token:'test-only'}),{headers:{'content-type':'application/json'}})
await api.login('test','test','','')
const raw=':keepalive\r\n\r\nevent:snapshot\r\ndata:{"name":"五山"}\r\n\r\nevent:other\ndata:ignored\n\nevent: snapshot\ndata:1\ndata:2\n\n'
const bytes=new TextEncoder().encode(raw)
// One-byte chunks cover split UTF-8 characters, CRLF delimiters and frame boundaries.
globalThis.fetch=async(url,options)=>{
  assert.equal(options.headers.Authorization,'Bearer test-only')
  assert.ok(!url.includes('test-only'))
  return new Response(new ReadableStream({start(controller){for(const byte of bytes)controller.enqueue(Uint8Array.of(byte));controller.close()}}),{headers:{'content-type':'text/event-stream'}})
}
const events=[]
await api.springEvents('/events',new AbortController().signal,data=>events.push(data),()=>{})
assert.deepEqual(events,['{"name":"五山"}','1\n2'])
globalThis.fetch=async()=>new Response(JSON.stringify({code:401}),{headers:{'content-type':'application/json'}})
await assert.rejects(()=>api.springEvents('/events',new AbortController().signal,()=>{},()=>{}))
assert.equal(signedOut,1)
globalThis.fetch=async()=>new Response('unavailable',{status:503})
await assert.rejects(()=>api.springEvents('/events',new AbortController().signal,()=>{},()=>{}))
console.log('SSE checks passed: authentication header, UTF-8/CRLF fragmentation, multi-line events, event filtering, expired session, server failure')
