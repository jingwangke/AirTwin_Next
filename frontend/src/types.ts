export type StepId = 'scene' | 'base' | 'mission' | 'simulation' | 'results'

export type RunStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'canceled'

export type AreaStatus = 'ok' | 'watch' | 'bad'

export type LayerKey = 'buildings' | 'coverage' | 'links' | 'nfz' | 'route'

export type ResultTab = 'coverage' | 'links' | 'events' | 'logs'

export type InspectorTab = 'params' | 'object' | 'ai'

export type ModalKind =
  | 'run'
  | 'cancel'
  | 'history'
  | 'compare'
  | 'ai'
  | 'evidence'
  | 'command'
  | null

export interface AreaRow {
  id: string
  name: string
  buildings: number
  coverage: number
  delta: number
  rsrp: number
  sinr: number
  worstCell: string
  status: AreaStatus
}

export interface Uav {
  id: string
  name: string
  mode: 'auto' | 'follow' | 'standby'
  mission: string
  altitude: number
  speed: number
  battery: number
  progress: number
  rsrp: number
  sinr: number
  servingCell: string
  pathLoss: number
  status: 'online' | 'standby'
  color: string
}

export interface RunPhase {
  key: string
  label: string
  state: 'done' | 'active' | 'pending'
  elapsed?: string
}

export interface SimulationRun {
  id: string
  status: RunStatus
  progress: number
  phase: string
  phaseIndex: number
  totalPhases: number
  elapsed: string
  total: string
  eta: string
  processed: number
  totalCells: number
  configHash: string
  message: string
  phases: RunPhase[]
}

export interface QueueRun {
  id: string
  status: RunStatus
  label: string
  time: string
  progress?: number
}

export interface EventItem {
  id: string
  at: string
  severity: 'info' | 'warning' | 'error' | 'success'
  title: string
  detail: string
  source: string
}

export interface LogItem {
  at: string
  level: 'INFO' | 'WARN' | 'ERROR'
  message: string
}

export interface AiSuggestion {
  id: string
  title: string
  summary: string
  target: string
  currentValue: string
  proposedValue: string
  impact: string
  basis: string
  evidence: string[]
}

export interface ConfigValues {
  scene: string
  sceneVersion: string
  band: string
  bandwidth: string
  model: string
  grid: string
  boundary: string
  boundaryPoints: number
  power: number
  bsEnabled: number
  bsTotal: number
  uavEnabled: number
  uavTotal: number
  mission: string
  nfz: number
}

export interface OutputArtifact {
  id: string
  name: string
  size: string
  kind: 'cog' | 'parquet' | 'pdf'
}

export interface ProjectInfo {
  id: string
  name: string
  sceneName: string
  sceneVersion: string
}

export interface ConsoleData {
  project: ProjectInfo
  run: SimulationRun
  uavs: Uav[]
  areas: AreaRow[]
  events: EventItem[]
  logs: LogItem[]
  queue: QueueRun[]
  config: ConfigValues
  outputs: OutputArtifact[]
  ai: AiSuggestion | null
  comparison: {
    baseline: string
    current: string
    rows: Array<{
      label: string
      baseline: string
      current: string
      delta: string
      tone: 'up' | 'down' | 'neutral'
    }>
  }
}

export interface SelectedObject {
  type: 'scene' | 'building' | 'base' | 'uav' | 'mission' | 'nfz' | 'run'
  id: string
  name: string
}

export interface ToastMessage {
  id: number
  title: string
  detail?: string
  tone: 'success' | 'info' | 'warning' | 'error'
}
