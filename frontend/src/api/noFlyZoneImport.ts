import type { SceneDocument } from './buildingGeometry'
import type { NoFlyZone } from './inspectionMission'

type Bounds = SceneDocument['bounds']
export const MAX_NO_FLY_ZONES = 100
export const NO_FLY_ZONE_KEYS = ['xM', 'yM', 'radiusM', 'minAltitudeM', 'maxAltitudeM'] as const

export function noFlyZoneError(zone: NoFlyZone, bounds: Bounds): string | null {
    if (NO_FLY_ZONE_KEYS.some(key => !Number.isFinite(zone[key]))) return '坐标、半径和高度必须是有效数字。'
    if (zone.xM < 0 || zone.xM > bounds.widthM || zone.yM < 0 || zone.yM > bounds.lengthM)
        return '中心超出当前仿真区域，请检查坐标系或切换区域。'
    if (zone.radiusM < .1 || zone.radiusM > 100000) return '半径须在 0.1–100,000 米之间。'
    if (zone.minAltitudeM < 0 || zone.maxAltitudeM <= zone.minAltitudeM || zone.maxAltitudeM > bounds.maxAltitudeM)
        return `最高高度须大于最低高度，且高度范围不得超出 0–${bounds.maxAltitudeM} 米。`
    return null
}

function record(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function zoneDocument(text: string, label: string) {
    try { return record(JSON.parse(text.replace(/^\uFEFF/, ''))) }
    catch { throw Error(`${label}文件不是有效的 JSON。`) }
}

function readZones(rows: unknown[], frame: unknown, bounds: Bounds, kind: string): NoFlyZone[] {
    if (rows.length > MAX_NO_FLY_ZONES) throw Error(`文件最多支持 ${MAX_NO_FLY_ZONES} 个${kind}。`)
    if (frame !== 'LOCAL_ENU' && frame !== 'WGS84') throw Error(`${kind}坐标系只支持 LOCAL_ENU 或 WGS84。`)
    const scale = 111320 * Math.cos(bounds.originLatitude * Math.PI / 180)
    return rows.map((value, i): NoFlyZone => {
        const zone = record(value), label = `${kind} ${i + 1}`
        if (!zone) throw Error(`${label}：须为 JSON 对象。`)
        const allowed = frame === 'WGS84'
            ? ['longitude', 'latitude', 'radiusM', 'minAltitudeM', 'maxAltitudeM'] : NO_FLY_ZONE_KEYS
        if (Object.keys(zone).some(key => !allowed.some(field => field === key))) throw Error(`${label}：含有不支持的字段，请检查文件格式。`)
        const number = (key: string, fallback?: number) => {
            const n = zone[key] === undefined ? fallback : zone[key]
            if (typeof n !== 'number' || !Number.isFinite(n)) throw Error(`${label}：${key} 必须是有效数字。`)
            return n
        }
        let xM: number, yM: number
        if (frame === 'WGS84') {
            const lon = number('longitude'), lat = number('latitude')
            if (Math.abs(lon) > 180 || Math.abs(lat) > 90) throw Error(`${label}：经纬度超出范围。`)
            xM = (lon - bounds.originLongitude) * scale
            yM = (lat - bounds.originLatitude) * 111320
        } else { xM = number('xM'); yM = number('yM') }
        const result = { xM, yM, radiusM: number('radiusM'), minAltitudeM: number('minAltitudeM', 0),
            maxAltitudeM: number('maxAltitudeM', bounds.maxAltitudeM) }
        const error = noFlyZoneError(result, bounds)
        if (error) throw Error(`${label}：${error}`)
        return result
    })
}

export function parseNoFlyZones(text: string, bounds: Bounds): NoFlyZone[] {
    const doc = zoneDocument(text, '禁飞区')
    if (!doc || !Array.isArray(doc.noFlyZones)) throw Error('请选择包含 noFlyZones 数组的禁飞区 JSON。')
    if (!doc.noFlyZones.length || doc.noFlyZones.length > MAX_NO_FLY_ZONES)
        throw Error(`文件须包含 1–${MAX_NO_FLY_ZONES} 个禁飞区。`)
    return readZones(doc.noFlyZones, doc.coordinateFrame ?? 'LOCAL_ENU', bounds, '禁飞区')
}

export function parseReplanZones(text: string, bounds: Bounds) {
    const doc = zoneDocument(text, '重规划区域')
    if (!doc) throw Error('请选择包含 riskZones 或 noFlyZones 数组的区域 JSON。')
    const { riskZones = [], noFlyZones = [], coordinateFrame = 'LOCAL_ENU' } = doc
    if (!Array.isArray(riskZones) || !Array.isArray(noFlyZones) || (!riskZones.length && !noFlyZones.length))
        throw Error('文件须包含 riskZones 或 noFlyZones 数组，且至少有一个区域。')
    return {
        riskZones: readZones(riskZones, coordinateFrame, bounds, '风险区'),
        noFlyZones: readZones(noFlyZones, coordinateFrame, bounds, '禁飞区'),
    }
}

export function mergeNoFlyZones(current: NoFlyZone[], imported: NoFlyZone[], label = '禁飞区'): NoFlyZone[] {
    const combined = [...current]
    for (const zone of imported) {
        if (!combined.some(existing => NO_FLY_ZONE_KEYS.every(key => existing[key] === zone[key]))) combined.push(zone)
    }
    if (combined.length > MAX_NO_FLY_ZONES) throw Error(`当前任务最多支持 ${MAX_NO_FLY_ZONES} 个${label}。`)
    return combined
}
