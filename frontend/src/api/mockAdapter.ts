import { mockConsoleData, runHistory } from '../data/mockData'
import type { ConfigValues, ConsoleData, RunStatus } from '../types'
import type { ApplySuggestionRequest, RunHistoryItem, StartSimulationRequest } from './types'

const clone = <T,>(value: T): T => structuredClone(value)
const runs = new Map<string, ConsoleData>()
const histories: RunHistoryItem[] = runHistory.map((run) => ({ ...run, status: run.status as RunStatus }))
const savedConfigs = new Map<string, ConfigValues>()
let sequence = 248
for (const history of histories) {
  const data = clone(mockConsoleData)
  data.run.id = history.id
  data.run.status = history.status
  if (history.id !== mockConsoleData.run.id) {
    data.run.phase = history.status === 'succeeded' ? '已完成' : history.status === 'failed' ? '失败' : '已取消'
    data.run.progress = history.status === 'succeeded' ? 100 : 0
    data.run.elapsed = history.duration
    data.config.power = parseFloat(history.power)
    data.comparison = { baseline: '', current: history.id, rows: [] }
    data.ai = null
    // Older runs have no detailed fixtures: do not relabel the current run's results.
    data.areas = []; data.uavs = []; data.events = []; data.logs = []; data.outputs = []
  }
  runs.set(history.id, data)
}
function wait(signal?: AbortSignal, ms = 220): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason); return }
    const abort = () => { clearTimeout(timer); reject(signal?.reason ?? new DOMException('Aborted', 'AbortError')) }
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve() }, ms)
    signal?.addEventListener('abort', abort, { once: true })
  })
}
const requireRun = (runId: string) => { const data = runs.get(runId); if (!data) throw new Error('演示运行不存在'); return data }
export async function fetchConsole(projectId: string, runId: string, signal?: AbortSignal) {
  await wait(signal)
  if (projectId !== 'wushan' || !runs.has(runId)) return null
  const data = clone(requireRun(runId))
  data.queue = histories.slice(0, 3).map((item) => ({ id: item.id, status: item.status, label: item.scenario, time: item.started, progress: runs.get(item.id)?.run.progress }))
  return data
}
export async function fetchRunHistory(projectId: string, cursor: string | null, signal?: AbortSignal) {
  await wait(signal)
  if (projectId !== 'wushan') return { items: [], next_cursor: null }
  const start = Number(cursor ?? 0)
  if (!Number.isInteger(start) || start < 0) throw new Error('无效分页游标')
  return { items: clone(histories.slice(start, start + 3)), next_cursor: start + 3 < histories.length ? String(start + 3) : null }
}
export async function startSimulation(projectId: string, input: StartSimulationRequest) {
  await wait(undefined, 520)
  if (projectId !== 'wushan') throw new Error('演示项目不存在')
  const data = clone(requireRun(input.source_run_id))
  const runId = `R-${String(++sequence).padStart(4, '0')}`
  data.config = clone(input.config)
  data.run = { ...data.run, id: runId, status: 'queued', progress: 0, phase: '等待调度（演示）', phaseIndex: 0, elapsed: '00:00', total: '—', eta: '—', processed: 0, configHash: `mock-${sequence}`, message: '演示任务已排队，不执行物理仿真', phases: data.run.phases.map((phase) => ({ ...phase, state: 'pending', elapsed: undefined })) }
  data.areas = []; data.uavs = []; data.events = []; data.logs = []; data.outputs = []; data.ai = null
  data.comparison = { baseline: input.source_run_id, current: runId, rows: [] }
  runs.set(runId, data)
  histories.unshift({ id: runId, status: 'queued', scenario: `${data.config.scene} ${data.config.sceneVersion}`, model: data.config.model, power: `${data.config.power} W`, started: new Date().toLocaleTimeString('zh-CN'), duration: '—', coverage: '—' })
  return { runId }
}
export async function cancelSimulation(runId: string) {
  await wait()
  const data = requireRun(runId)
  if (!['queued', 'running'].includes(data.run.status)) throw new Error('任务已经结束，不能取消')
  data.run = { ...data.run, status: 'canceled', phase: '已取消', eta: '—', message: '演示运行已取消' }
  const item = histories.find((run) => run.id === runId)
  if (item) item.status = 'canceled'
  return { run_id: runId, status: 'canceled' as const }
}
export async function saveConfiguration(projectId: string, runId: string, config: ConfigValues) {
  await wait()
  requireRun(runId)
  savedConfigs.set(projectId, clone(config))
  return { savedAt: new Date().toISOString() }
}
export async function fetchResult<K extends 'areas' | 'uavs' | 'events' | 'logs'>(runId: string, key: K, signal?: AbortSignal): Promise<ConsoleData[K]> {
  await wait(signal)
  return clone(requireRun(runId)[key])
}
export async function fetchComparison(runId: string, baseline: string, signal?: AbortSignal) {
  await wait(signal)
  requireRun(baseline)
  const comparison = requireRun(runId).comparison
  return comparison.baseline === baseline ? clone(comparison) : { baseline, current: runId, rows: [] }
}
export async function fetchEvidence(suggestionId: string, signal?: AbortSignal) {
  await wait(signal)
  const suggestion = [...runs.values()].find((data) => data.ai?.id === suggestionId)?.ai
  if (!suggestion) throw new Error('建议不存在')
  return clone(suggestion.evidence)
}
export async function applySuggestion(suggestionId: string, input: ApplySuggestionRequest) {
  const source = requireRun(input.source_run_id)
  if (source.ai?.id !== suggestionId) throw new Error('建议与当前运行不匹配')
  // ConfigValues.power is not a per-base-station field. Never change all stations to 24 W.
  const result = await startSimulation(input.project_id, { source_run_id: input.source_run_id, config: source.config })
  const target = requireRun(result.runId)
  target.run.message = `演示：已接受 ${source.ai.target} ${source.ai.currentValue} → ${source.ai.proposedValue}；真实逐基站配置由后端应用`
  target.logs = [{ at: new Date().toLocaleTimeString('zh-CN'), level: 'INFO', message: target.run.message }]
  return result
}
