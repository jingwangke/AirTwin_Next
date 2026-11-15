import { positionAt, tracksFrom } from './replay'
import type { InspectionPoint, InspectionTask, NoFlyZone } from './inspectionMission'

export type FleetInput = Record<string, unknown> & { tasks: InspectionTask[]; unassignedWaypoints?: InspectionPoint[]; altitudeLayersM: number[]; operationalBoundary?: number[][]; noFlyZones?: NoFlyZone[]; riskZones?: NoFlyZone[] }
type Visit = InspectionTask['waypoints'][number] & { arrivalSeconds: number; departureSeconds: number }

export function continuation(input: FleetInput, result: unknown, second: number): FleetInput {
  if (input.presenceMode !== 'mission-active' || input.sectorActivitySchedule)
    throw Error('目前仅支持静态无线图的巡检任务续规划。')
  const dt = Number(input.timeStepSeconds ?? 1)
  if (!Number.isFinite(second) || second <= 0 || Math.abs(second/dt-Math.round(second/dt))>1e-7)
    throw Error(`事件时刻须大于 0，且是 ${dt} 秒的整数倍。`)
  const tracks = tracksFrom(result)
  const resolved = (result as {taskAssignments?:Pick<InspectionTask,'uavId'|'goal'>[]}|null)?.taskAssignments
  if (!tracks.length || tracks.length !== input.tasks.length) throw Error('原任务缺少可接续轨迹。')
  const tasks = tracks.flatMap(track => {
    const original = input.tasks.find(t=>t.uavId===track.uavId)
    const visits = (track as typeof track & { waypointVisits?: Visit[] }).waypointVisits
    if (!original || !Array.isArray(visits)) throw Error('原任务缺少巡检记录。')
    if (second >= track.timesSeconds.at(-1)!) return []
    const goal = input.autoDepotHeightM!==undefined?resolved?.find(t=>t.uavId===track.uavId)?.goal:original.goal
    if (!goal) throw Error('原任务缺少返航基地。')
    return [{
      ...original,
      start: positionAt(track, second),
      goal,
      earliestDepartureSeconds: Math.max(second,track.timesSeconds[0]),
      waypoints: visits.filter(v=>v.departureSeconds>second).map(v=>({
        id:v.id, position:v.position, dwellSeconds:v.departureSeconds-Math.max(second,v.arrivalSeconds),
      })),
    }]
  })
  if (!tasks.length) throw Error('该时刻所有无人机均已完成任务。')
  const next: FleetInput = {...input,tasks}
  delete next.unassignedWaypoints
  delete next.autoDepotHeightM
  return next
}
