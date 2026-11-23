import assert from 'node:assert/strict'
import {createServer} from 'vite'
const server=await createServer({server:{middlewareMode:true},optimizeDeps:{noDiscovery:true,include:[]},appType:'custom'})
try{
 const {uploadProjectAsset}=await server.ssrLoadModule('/src/api/assetUpload.ts')
 let calls=[],state='QUEUED'
 globalThis.fetch=async(path,options={})=>{calls.push({path,options});const data=path.endsWith('/asset-imports')?{id:'import1',state,progress:0}:path.endsWith('/asset-imports/import1')?{id:'import1',state:'SUCCEEDED',progress:100,asset_id:'asset1'}:{id:'asset1',filename:'map.zip'};return new Response(JSON.stringify({code:200,data}))}
 const file=new File([new Uint8Array(5_000_001)],'map.zip'),progress=[]
 const asset=await uploadProjectAsset('project',file,'CITY_MAP_ZIP',undefined,job=>progress.push(job.state))
 assert.equal(asset.id,'asset1');assert.deepEqual(progress,['QUEUED','SUCCEEDED'])
 const first=calls.find(c=>c.path.endsWith('/asset-imports')).options.body.get('requestKey');assert.ok(first)
 state='CANCELLED';await assert.rejects(()=>uploadProjectAsset('project',file,'CITY_MAP_ZIP'),/取消/)
 assert.equal(calls.filter(c=>c.path.endsWith('/asset-imports'))[1].options.body.get('requestKey'),first,'Retry preserves the same file idempotency key')
 state='QUEUED';const abort=new AbortController();const previous=calls.length
 await assert.rejects(()=>uploadProjectAsset('project',file,'CITY_MAP_ZIP',abort.signal,()=>abort.abort()),e=>e.name==='AbortError')
 assert.equal(calls.length,previous+1,'Closing UI stops polling without cancelling the durable server task')
 const small=new File(['{}'],'building.geojson');await uploadProjectAsset('project',small,'BUILDINGS_GEOJSON')
 assert.ok(calls.at(-1).path.endsWith('/assets'));assert.equal(calls.at(-1).options.body.get('kind'),'BUILDINGS_GEOJSON')
 console.log('Asset import UI checks passed: async polling, idempotency, cancellation, scope disposal and legacy uploads')
}finally{await server.close()}
