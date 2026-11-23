import { spring,pid } from './spring';
export interface ImportJob {id:string;filename:string;state:string;progress:number;asset_id?:string;error_message?:string}
const keys=new WeakMap<File,string>();
export async function uploadProjectAsset<T extends {id:string;filename:string}>(project:string,file:File,kind:string,signal?:AbortSignal,onProgress?:(job:ImportJob)=>void):Promise<T>{
 const body=new FormData();body.append('file',file);
 if(kind!=='CITY_MAP_ZIP'||file.size<=5_000_000){body.append('kind',kind);return spring<T>(`${pid(project)}/assets`,{method:'POST',body,signal,timeoutMs:120000});}
 let key=keys.get(file);if(!key){key=crypto.randomUUID();keys.set(file,key);}body.append('requestKey',key);
 let job=await spring<ImportJob>(`${pid(project)}/asset-imports`,{method:'POST',body,signal,timeoutMs:600000});
 for(;;){onProgress?.(job);if(job.state==='SUCCEEDED'&&job.asset_id)return spring<T>(`${pid(project)}/assets/${job.asset_id}`,{signal});
  if(['FAILED','CANCELLED'].includes(job.state))throw Error(job.error_message??'地图导入已取消');
  await new Promise<void>((resolve,reject)=>{const cancel=()=>{clearTimeout(timer);reject(new DOMException('Aborted','AbortError'));};const timer=setTimeout(()=>{signal?.removeEventListener('abort',cancel);resolve();},1500);if(signal?.aborted)cancel();else signal?.addEventListener('abort',cancel,{once:true});});
  job=await spring<ImportJob>(`${pid(project)}/asset-imports/${job.id}`,{signal});
 }
}
