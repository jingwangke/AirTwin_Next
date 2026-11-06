type Validator = (value: unknown) => void
const fail = (): never => { throw new Error('响应字段缺失或类型不符合 API 契约') }
export const string: Validator = (v) => { if (typeof v !== 'string') fail() }
const number: Validator = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) fail() }
const oneOf = (...values: string[]): Validator => (v) => { if (typeof v !== 'string' || !values.includes(v)) fail() }
export const nullable = (validate: Validator): Validator => (v) => { if (v !== null) validate(v) }
export const array = (validate: Validator): Validator => (v) => { if (!Array.isArray(v)) fail(); (v as unknown[]).forEach(validate) }
export const object = (fields: Record<string, Validator>): Validator => (v) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail()
  for (const [key, validate] of Object.entries(fields)) validate((v as Record<string, unknown>)[key])
}
const strings = (...names: string[]) => Object.fromEntries(names.map((name) => [name, string]))
const numbers = (...names: string[]) => Object.fromEntries(names.map((name) => [name, number]))
export const status = oneOf('queued', 'running', 'succeeded', 'failed', 'canceled')
export const area = object({ ...strings('id', 'name', 'worstCell'), ...numbers('buildings', 'coverage', 'delta', 'rsrp', 'sinr'), status: oneOf('ok', 'watch', 'bad') })
export const uav = object({ ...strings('id', 'name', 'mission', 'servingCell', 'color'), ...numbers('altitude', 'speed', 'battery', 'progress', 'rsrp', 'sinr', 'pathLoss'), mode: oneOf('auto', 'follow', 'standby'), status: oneOf('online', 'standby') })
export const event = object({ ...strings('id', 'at', 'title', 'detail', 'source'), severity: oneOf('info', 'warning', 'error', 'success') })
export const log = object({ ...strings('at', 'message'), level: oneOf('INFO', 'WARN', 'ERROR') })
const config = object({ ...strings('scene', 'sceneVersion', 'band', 'bandwidth', 'model', 'grid', 'boundary', 'mission'), ...numbers('boundaryPoints', 'power', 'bsEnabled', 'bsTotal', 'uavEnabled', 'uavTotal', 'nfz') })
const suggestion = object({ ...strings('id', 'title', 'summary', 'target', 'currentValue', 'proposedValue', 'impact', 'basis'), evidence: array(string) })
export const simulation = object({
  project: object(strings('id', 'name', 'sceneName', 'sceneVersion')),
  run: object({ ...strings('id', 'phase', 'elapsed', 'total', 'eta', 'configHash', 'message'), ...numbers('progress', 'phaseIndex', 'totalPhases', 'processed', 'totalCells'), status,
    phases: array(object({ ...strings('key', 'label'), state: oneOf('done', 'active', 'pending') })) }),
  config, uavs: array(uav), queue: array(object({ ...strings('id', 'label', 'time'), status })),
  outputs: array(object({ ...strings('id', 'name', 'size'), kind: oneOf('cog', 'parquet', 'pdf') })),
  ai: nullable(suggestion), baseline_run_id: nullable(string),
})
export const history = object({ items: array(object({ ...strings('id', 'scenario', 'model', 'power', 'started', 'duration', 'coverage'), status })), next_cursor: nullable(string) })
export const comparison = object({ ...strings('baseline', 'current'), rows: array(object({ ...strings('label', 'baseline', 'current', 'delta'), tone: oneOf('up', 'down', 'neutral') })) })
