import type { AreaRow, ConfigValues, ConsoleData, EventItem, LogItem, Uav } from '../types'
import type { AcceptedRunResponse, ApplySuggestionRequest, ArtifactDownloadResponse, CancelResponse, ComparisonResponse, EvidenceResponse, ListResponse, RunHistoryResponse, SaveConfigurationResponse, SimulationResponse, StartSimulationRequest } from './types'
import * as v from './validation'

export const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false'
const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')
const timeout = Number(import.meta.env.VITE_API_TIMEOUT_MS ?? 15000)
export class ApiError extends Error {
  constructor(message: string, readonly status = 0, readonly path = '') { super(message); this.name = 'ApiError' }
}
export const errorMessage = (error: unknown) => error instanceof Error ? error.message : '请求失败，请重试'
const id = encodeURIComponent
const projectPath = (projectId: string) => `/api/v1/projects/${id(projectId)}`
const runPath = (runId: string) => `/api/v1/runs/${id(runId)}`
const mock = () => import('./mockAdapter')

async function request<T>(path: string, validate: (value: unknown) => void, options: RequestInit = {}): Promise<T> {
  const controller = new AbortController()
  const aborted = () => controller.abort(options.signal?.reason)
  if (options.signal?.aborted) aborted()
  options.signal?.addEventListener('abort', aborted, { once: true })
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; controller.abort() }, Number.isFinite(timeout) && timeout > 0 ? timeout : 15000)
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      ...options, signal: controller.signal, credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
    })
    if (!response.ok) {
      const hint = response.status === 404 || response.status === 501 ? '资源不存在或接口待接入' : response.status === 401 || response.status === 403 ? '身份验证失败或无访问权限' : '服务器拒绝了请求'
      throw new ApiError(`${hint}（HTTP ${response.status}）：${path}`, response.status, path)
    }
    const value: unknown = response.status === 204 ? null : await response.json()
    try { validate(value) } catch { throw new ApiError(`API 响应结构不匹配：${path}，请核对 docs/API_CONTRACT.md`, response.status, path) }
    return value as T
  } catch (error) {
    if (options.signal?.aborted) throw error
    if (error instanceof ApiError) throw error
    if (timedOut) throw new ApiError(`请求超时，请检查服务或稍后重试：${path}`, 0, path)
    if (error instanceof SyntaxError) throw new ApiError(`接口没有返回有效 JSON（检查 API 地址及代理配置）：${path}`, 0, path)
    throw new ApiError(`无法连接 API，请检查网络、服务地址和 CORS：${path}`, 0, path)
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', aborted)
  }
}

export async function fetchConsole(projectId: string, runId: string, signal?: AbortSignal): Promise<ConsoleData | null> {
  if (USE_MOCK) return (await mock()).fetchConsole(projectId, runId, signal)
  const dto = await request<SimulationResponse | null>(`${projectPath(projectId)}/simulations/${id(runId)}`, v.nullable(v.simulation), { signal })
  if (!dto) return null
  if (dto.project.id !== projectId || dto.run.id !== runId) throw new ApiError('接口返回的项目 / 运行 ID 与当前路由不一致')
  return { ...dto, areas: [], events: [], logs: [], comparison: { baseline: dto.baseline_run_id ?? '', current: dto.run.id, rows: [] } }
}
export async function fetchRunHistory(projectId: string, cursor: string | null, signal?: AbortSignal): Promise<RunHistoryResponse> {
  if (USE_MOCK) return (await mock()).fetchRunHistory(projectId, cursor, signal)
  return request(`${projectPath(projectId)}/runs?cursor=${encodeURIComponent(cursor ?? '')}`, v.history, { signal })
}
export async function startSimulation(projectId: string, input: StartSimulationRequest): Promise<{ runId: string }> {
  if (USE_MOCK) return (await mock()).startSimulation(projectId, input)
  const dto = await request<AcceptedRunResponse>(`${projectPath(projectId)}/simulations`, v.object({ run_id: v.string }), { method: 'POST', body: JSON.stringify(input) })
  if (!dto.run_id || dto.run_id === input.source_run_id) throw new ApiError('创建仿真必须返回新的 run_id')
  return { runId: dto.run_id }
}
export async function cancelSimulation(runId: string): Promise<CancelResponse> {
  if (USE_MOCK) return (await mock()).cancelSimulation(runId)
  const dto = await request<CancelResponse | null>(`${runPath(runId)}/cancel`, (value) => {
    if (value === null) return
    v.object({ run_id: v.string })(value)
    const status = (value as CancelResponse).status
    if (status !== undefined) v.status(status)
  }, { method: 'POST' })
  if (dto && dto.run_id !== runId) throw new ApiError('取消接口返回了不匹配的 run_id')
  return dto ?? { run_id: runId }
}
export async function saveConfiguration(projectId: string, runId: string, config: ConfigValues): Promise<{ savedAt: string }> {
  if (USE_MOCK) return (await mock()).saveConfiguration(projectId, runId, config)
  const dto = await request<SaveConfigurationResponse>(`${projectPath(projectId)}/configs`, v.object({ saved_at: v.string }), { method: 'POST', body: JSON.stringify({ source_run_id: runId, config }) })
  return { savedAt: dto.saved_at }
}
async function result<T>(runId: string, resource: string, validate: (value: unknown) => void, signal?: AbortSignal): Promise<T[]> {
  const dto = await request<ListResponse<T>>(`${runPath(runId)}/${resource}`, v.object({ items: v.array(validate) }), { signal })
  return dto.items
}
export async function fetchCoverage(runId: string, signal?: AbortSignal): Promise<AreaRow[]> {
  return USE_MOCK ? (await mock()).fetchResult(runId, 'areas', signal) : result(runId, 'coverage', v.area, signal)
}
export async function fetchLinks(runId: string, signal?: AbortSignal): Promise<Uav[]> {
  return USE_MOCK ? (await mock()).fetchResult(runId, 'uavs', signal) : result(runId, 'links', v.uav, signal)
}
export async function fetchEvents(runId: string, signal?: AbortSignal): Promise<EventItem[]> {
  return USE_MOCK ? (await mock()).fetchResult(runId, 'events', signal) : result(runId, 'events', v.event, signal)
}
export async function fetchLogs(runId: string, signal?: AbortSignal): Promise<LogItem[]> {
  return USE_MOCK ? (await mock()).fetchResult(runId, 'logs', signal) : result(runId, 'logs', v.log, signal)
}
export async function fetchComparison(runId: string, baseline: string, signal?: AbortSignal): Promise<ComparisonResponse> {
  if (USE_MOCK) return (await mock()).fetchComparison(runId, baseline, signal)
  return request(`${runPath(runId)}/compare?baseline=${id(baseline)}`, v.comparison, { signal })
}
export async function fetchEvidence(suggestionId: string, signal?: AbortSignal): Promise<string[]> {
  if (USE_MOCK) return (await mock()).fetchEvidence(suggestionId, signal)
  const dto = await request<EvidenceResponse>(`/api/v1/ai/suggestions/${id(suggestionId)}/evidence`, v.object({ suggestion_id: v.string, items: v.array(v.string) }), { signal })
  if (dto.suggestion_id !== suggestionId) throw new ApiError('建议依据 ID 不匹配')
  return dto.items
}
export async function applySuggestion(suggestionId: string, input: ApplySuggestionRequest): Promise<{ runId: string }> {
  if (USE_MOCK) return (await mock()).applySuggestion(suggestionId, input)
  const dto = await request<AcceptedRunResponse>(`/api/v1/ai/suggestions/${id(suggestionId)}/apply`, v.object({ run_id: v.string }), { method: 'POST', body: JSON.stringify(input) })
  if (!dto.run_id || dto.run_id === input.source_run_id) throw new ApiError('应用建议必须创建新运行，不能覆盖当前运行')
  return { runId: dto.run_id }
}
export async function getArtifactDownload(runId: string, artifactId: string): Promise<string> {
  if (USE_MOCK) throw new ApiError('演示模式没有真实产物，文件下载待接入')
  const dto = await request<ArtifactDownloadResponse>(`${runPath(runId)}/artifacts/${id(artifactId)}/download`, v.object({ url: v.string }))
  const url = new URL(dto.url, `${API_BASE || window.location.origin}/`)
  if (!['http:', 'https:'].includes(url.protocol)) throw new ApiError('下载地址协议不受支持')
  return url.href
}
