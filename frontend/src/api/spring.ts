// Spring/AirTwin protocol. Never fall back to mock data after a real request fails.
export interface Page<T> { rows: T[]; total: number }
export interface Project { id: string; name: string; owner_id?:number }
export interface Scene { id: string; name: string; current_version: number }
export interface Job { submission_source?: 'AGENT'|'PLATFORM'; id: string; kind: string; state: string; progress: number; scene_id?:string; scene_version?:number; record_id?:string; run_number?:number; error_message?: string; result?: unknown; stage?: string; stageProgress?: number; radioJobId?: string; created_at?:string; updated_at?:string }
export interface Captcha { uuid: string; img: string; captchaEnabled: boolean }
export class ServiceError extends Error { constructor(message: string, public code: number) { super(message) } }
let token = '' // Memory only: no tokens in URLs, persistent storage or console logs.
// Fetch-based SSE supports the same Authorization header as REST; no token in URL.
export async function springEvents(path:string, signal:AbortSignal, onEvent:(data:string)=>void, onOpen:()=>void) {
  const response=await fetch(`/spring${path}`,{signal,headers:{Accept:'text/event-stream',...(token?{Authorization:`Bearer ${token}`}:{})}})
  if(response.status===401){clearSession();throw new ServiceError('登录已失效',401)}
  if(!response.ok||!response.headers.get('content-type')?.includes('text/event-stream')||!response.body) {
    if(response.headers.get('content-type')?.includes('application/json')){
      const value=await response.json();if(value.code===401)clearSession()
    }
    throw new Error('任务推送暂不可用')
  }
  const reader=response.body.getReader(), decoder=new TextDecoder()
  let buffer=''
  try {
    while(!signal.aborted){
      const next=await reader.read();if(next.done)break
      onOpen()
      buffer=(buffer+decoder.decode(next.value,{stream:true})).replace(/\r\n/g,'\n')
      if(buffer.length>1_000_000)throw new Error('任务推送数据过大')
      let boundary:number
      while((boundary=buffer.indexOf('\n\n'))>=0){
        const block=buffer.slice(0,boundary);buffer=buffer.slice(boundary+2)
        const lines=block.split('\n')
        if(lines.some(line=>line.trim()==='event:snapshot'||line.trim()==='event: snapshot')){
          const data=lines.filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n')
          onEvent(data)
        }
      }
    }
  } finally {await reader.cancel().catch(()=>{});reader.releaseLock()}
}
export function clearSession() { token = ''; window.dispatchEvent(new Event('airtwin-signout')) }
export async function spring<T>(path: string, request: RequestInit & {timeoutMs?:number} = {}): Promise<T> {
  const {timeoutMs=20000,...options}=request
  const controller = new AbortController()
  const abort = () => controller.abort()
  options.signal?.addEventListener('abort', abort, { once: true })
  if (options.signal?.aborted) abort()
  const timeout = setTimeout(abort, timeoutMs)
  try {
    const response = await fetch(`/spring${path}`, { ...options, signal: controller.signal,
      headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...options.headers } })
    const text = await response.text()
    if(response.status===403 && text.includes('Invalid CORS request'))throw new ServiceError('请求来源被后端拒绝：请将当前浏览器地址加入 ALLOWED_ORIGINS 并重新创建 API 容器',403)
    if(response.status===429)throw new ServiceError('请求过于频繁，请稍后重试',429)
    if(response.status===413)throw new ServiceError('上传文件超过服务器大小限制',413)
    let data:unknown
    try { data=JSON.parse(text) } catch { throw new ServiceError(`接口返回非 JSON 响应（HTTP ${response.status}），请检查代理或后端日志`,response.status) }
    if (!data || typeof data !== 'object' || !('code' in data) || typeof data.code !== 'number') throw new ServiceError('接口响应不符合 Spring 协议', response.status)
    const envelope = data as { code: number; msg?: string; data?: unknown }
    if (!response.ok || envelope.code !== 200) {
      if (envelope.code === 401 || response.status === 401) clearSession()
      throw new ServiceError(envelope.msg || `请求失败 (${response.status}/${envelope.code})`, envelope.code)
    }
    return (envelope.data === undefined ? data : envelope.data) as T
  } catch (error) {
    if (error instanceof ServiceError) throw error
    if (options.signal?.aborted) throw error
    throw new ServiceError(controller.signal.aborted ? '请求超时，请重试' : '服务连接或响应异常，请确认 Spring 后端已启动', 0)
  } finally { clearTimeout(timeout); options.signal?.removeEventListener('abort', abort) }
}
export async function login(username: string, password: string, code: string, uuid: string) {
  const result = await spring<{ token: string }>('/login', { method: 'POST', body: JSON.stringify({ username, password, code, uuid }) })
  if (typeof result.token !== 'string' || !result.token) throw new ServiceError('登录响应缺少令牌', 0)
  token = result.token
}
export async function logout() { await spring('/logout', { method: 'POST' }); clearSession() }
// Asset content is binary, not the usual AjaxResult envelope. Keep authentication in headers.
export async function springAsset(path:string, signal?:AbortSignal,maxBytes=5_000_000):Promise<ArrayBuffer> {
  const controller=new AbortController(), abort=()=>controller.abort()
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort()
  const timeout=setTimeout(abort,20000)
  try {
    const response=await fetch(`/spring${path}`,{signal:controller.signal,headers:token?{Authorization:`Bearer ${token}`}:{}})
    if(response.status===401){clearSession();throw new Error('登录已失效，请重新登录')}
    if(!response.ok)throw new Error(`建筑文件读取失败（HTTP ${response.status}）`)
    if(response.headers.get('content-type')?.includes('application/json')) {
      const value=await response.clone().json()
      if(typeof value.code==='number'&&value.code!==200){if(value.code===401)clearSession();throw new Error(value.msg||'建筑文件读取失败')}
    }
    const size=Number(response.headers.get('content-length'))
    if(size>maxBytes)throw new Error('建筑资源超过显示大小限制')
    const data=await response.arrayBuffer()
    if(data.byteLength>maxBytes)throw new Error('建筑资源超过显示大小限制')
    return data
  } finally {clearTimeout(timeout);signal?.removeEventListener('abort',abort)}
}
const jobExportTypes={xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',csv:'text/csv',json:'application/json'} as const
export type JobExportFormat=keyof typeof jobExportTypes
export async function springJobExport(project:string, id:string, format:JobExportFormat, sheets:readonly string[], signal:AbortSignal):Promise<Blob> {
  const type=jobExportTypes[format]
  const query=new URLSearchParams({format})
  if(format==='xlsx')query.set('sheets',sheets.join(','))
  const path=`${pid(project)}/jobs/${encodeURIComponent(id)}/export?${query}`
  const response=await fetch(`/spring${path}`,{signal,headers:{Accept:format==='json'?type:`${type}, application/json`,...(token?{Authorization:`Bearer ${token}`}:{})}})
  const content=response.headers.get('content-type')??''
  // The JSON format and a AirTwin permission-error envelope may both be HTTP 200/application/json.
  if(response.ok&&content.includes(type)&&/^attachment(?:;|$)/i.test(response.headers.get('content-disposition')??''))return response.blob()
  const data=content.includes('application/json')?await response.json().catch(()=>null):null
  if(response.status===401||data?.code===401)clearSession()
  throw new ServiceError(data?.msg??`导出失败（HTTP ${response.status}）`,data?.code??response.status)
}
export const pid = (id: string) => `/airtwin/projects/${encodeURIComponent(id)}`
export const active = (state: string) => ['QUEUED','RUNNING','CANCEL_REQUESTED'].includes(state)
export const states: Record<string,string> = { QUEUED:'排队中', RUNNING:'计算中', CANCEL_REQUESTED:'正在取消', SUCCEEDED:'已完成', FAILED:'失败', CANCELLED:'已取消' }
