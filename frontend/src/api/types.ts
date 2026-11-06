import type { AreaRow, ConfigValues, ConsoleData, EventItem, LogItem, RunStatus, Uav } from '../types'

// Phase 1 provisional contract; replace with generated types when OpenAPI is available.
export interface SimulationResponse extends Omit<ConsoleData, 'areas' | 'events' | 'logs' | 'comparison'> { baseline_run_id: string | null }
export interface StartSimulationRequest { source_run_id: string; config: ConfigValues }
export interface AcceptedRunResponse { run_id: string }
export interface SaveConfigurationRequest { source_run_id: string; config: ConfigValues }
export interface SaveConfigurationResponse { saved_at: string }
export interface ApplySuggestionRequest { project_id: string; source_run_id: string }
export interface CancelResponse { run_id: string; status?: RunStatus }
export interface ListResponse<T> { items: T[] }
export interface RunHistoryItem { id: string; status: RunStatus; scenario: string; model: string; power: string; started: string; duration: string; coverage: string }
export interface RunHistoryResponse extends ListResponse<RunHistoryItem> { next_cursor: string | null }
export type CoverageResponse = ListResponse<AreaRow>
export type LinksResponse = ListResponse<Uav>
export type EventsResponse = ListResponse<EventItem>
export type LogsResponse = ListResponse<LogItem>
export type ComparisonResponse = ConsoleData['comparison']
export interface EvidenceResponse { suggestion_id: string; items: string[] }
export interface ArtifactDownloadResponse { url: string }
