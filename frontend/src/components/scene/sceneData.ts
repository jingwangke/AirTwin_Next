export const MAP_W = 1200
export const MAP_H = 570

export interface Point {
  x: number
  y: number
}

export interface ScreenPoint {
  x: number
  y: number
}

export interface RenderBuilding {
  id: string
  shadow: string
  sides: Array<{ d: string; fill: string }>
  top: { d: string; fill: string; stroke: string; strokeWidth: number; glass: boolean }
  bands: Array<{ x1: number; y1: number; x2: number; y2: number }>
  seam?: { x1: number; y1: number; x2: number; y2: number }
  roof?: { x: number; y: number; w: number; h: number }
}

export interface RenderOuterBuilding {
  id: string
  sides: Array<{ d: string; fill: string }>
  top: string
}

export interface CoverageShape {
  id: string
  path: string
  color: string
  gradient: 'covTeal' | 'covCyan' | 'covAmber' | 'covBlue'
  rings: string[]
}

export interface RoadShape {
  id: string
  path: string
}

export interface BaseStationShape {
  id: string
  label: string
  x: number
  y: number
  screen: ScreenPoint
  color: string
  showLabel: boolean
  labelBelow: boolean
}

export interface DroneShape {
  id: string
  name: string
  x: number
  y: number
  z: number
  screen: ScreenPoint
  ground: ScreenPoint
  color: string
}

export interface SceneData {
  campusPath: string
  nfzPath: string
  nfzLabel: ScreenPoint
  outerBuildings: RenderOuterBuilding[]
  buildings: RenderBuilding[]
  coverage: CoverageShape[]
  roads: RoadShape[]
  baseStations: BaseStationShape[]
  routeAir: string
  routeGround: string
  waypoints: Array<{ x: number; y: number; kind: 'start' | 'end' | 'mid' }>
  drones: DroneShape[]
  labels: Array<{ x: number; y: number; text: string; size: number; opacity: number; spacing: number }>
}

const CAMPUS: Point[] = [
  { x: 292, y: 42 }, { x: 438, y: 22 }, { x: 568, y: 46 }, { x: 646, y: 94 },
  { x: 704, y: 86 }, { x: 786, y: 132 }, { x: 792, y: 210 }, { x: 850, y: 264 },
  { x: 834, y: 346 }, { x: 862, y: 414 }, { x: 818, y: 474 }, { x: 836, y: 548 },
  { x: 776, y: 606 }, { x: 792, y: 668 }, { x: 716, y: 720 }, { x: 674, y: 786 },
  { x: 586, y: 806 }, { x: 532, y: 846 }, { x: 452, y: 798 }, { x: 396, y: 748 },
  { x: 338, y: 716 }, { x: 300, y: 638 }, { x: 252, y: 586 }, { x: 268, y: 506 },
  { x: 220, y: 440 }, { x: 238, y: 364 }, { x: 204, y: 292 }, { x: 238, y: 224 },
  { x: 214, y: 152 }, { x: 250, y: 92 },
]

const ROADS: Point[][] = [
  [{ x: 250, y: 214 }, { x: 360, y: 206 }, { x: 500, y: 222 }, { x: 632, y: 210 }, { x: 760, y: 228 }, { x: 852, y: 260 }],
  [{ x: 248, y: 382 }, { x: 382, y: 370 }, { x: 510, y: 390 }, { x: 650, y: 376 }, { x: 790, y: 400 }, { x: 842, y: 430 }],
  [{ x: 282, y: 548 }, { x: 390, y: 532 }, { x: 520, y: 552 }, { x: 650, y: 548 }, { x: 760, y: 566 }, { x: 814, y: 600 }],
  [{ x: 344, y: 86 }, { x: 338, y: 210 }, { x: 348, y: 362 }, { x: 340, y: 526 }, { x: 356, y: 666 }, { x: 388, y: 772 }],
  [{ x: 548, y: 62 }, { x: 560, y: 194 }, { x: 552, y: 360 }, { x: 566, y: 536 }, { x: 556, y: 690 }, { x: 544, y: 798 }],
  [{ x: 712, y: 128 }, { x: 706, y: 260 }, { x: 720, y: 410 }, { x: 710, y: 566 }, { x: 718, y: 700 }],
  [{ x: 820, y: 252 }, { x: 806, y: 390 }, { x: 816, y: 530 }, { x: 790, y: 650 }],
]

const BASE_STATIONS = [
  { id: 'bs-01', label: 'BS-01', x: 336, y: 214 },
  { id: 'bs-02', label: 'BS-02', x: 520, y: 174 },
  { id: 'bs-03', label: 'BS-03', x: 704, y: 240 },
  { id: 'bs-04', label: 'BS-04', x: 812, y: 396 },
  { id: 'bs-05', label: 'BS-05', x: 690, y: 540 },
  { id: 'bs-06', label: 'BS-06', x: 520, y: 612 },
  { id: 'bs-07', label: 'BS-07', x: 414, y: 742 },
]

const ROUTE: Point[] = [
  { x: 300, y: 286 }, { x: 356, y: 264 }, { x: 422, y: 298 }, { x: 486, y: 258 },
  { x: 552, y: 294 }, { x: 622, y: 342 }, { x: 676, y: 410 }, { x: 640, y: 486 },
  { x: 578, y: 524 }, { x: 520, y: 590 }, { x: 480, y: 666 }, { x: 430, y: 728 },
  { x: 372, y: 760 },
]

const DRONES = [
  { id: 'uav-01', name: 'UAV-01', x: 448, y: 286, z: 70, color: '#B45309' },
  { id: 'uav-02', name: 'UAV-02', x: 650, y: 430, z: 86, color: '#EA580C' },
  { id: 'uav-03', name: 'UAV-03', x: 520, y: 590, z: 64, color: '#B45309' },
]

const CX = 600
const CY = 315
const ANG = (-10 * Math.PI) / 180
const SX = 1
const SY = 0.55
const ZS = 0.72
const cos = Math.cos(ANG)
const sin = Math.sin(ANG)

export function project(x: number, y: number, z = 0): ScreenPoint {
  const dx = x - 500
  const dy = y - 455
  const rx = dx * cos - dy * sin
  const ry = dx * sin + dy * cos
  return {
    x: CX + rx * SX,
    y: CY + ry * SY - z * ZS,
  }
}

function pointString(points: ScreenPoint[]): string {
  return points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
}

function polyPath(points: ScreenPoint[]): string {
  if (points.length === 0) return ''
  return `M${points.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' L')} Z`
}

function linePath(points: ScreenPoint[]): string {
  if (points.length === 0) return ''
  return `M${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} ` + points.slice(1).map((p) => `L${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
}

function smoothPath(points: ScreenPoint[]): string {
  if (points.length < 2) return ''
  let d = `M${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)]
    const p1 = points[i]
    const p2 = points[i + 1]
    const p3 = points[Math.min(points.length - 1, i + 2)]
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 }
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 }
    d += ` C${c1.x.toFixed(1)} ${c1.y.toFixed(1)},${c2.x.toFixed(1)} ${c2.y.toFixed(1)},${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
  }
  return d
}

function inside(x: number, y: number): boolean {
  let result = false
  for (let i = 0, j = CAMPUS.length - 1; i < CAMPUS.length; j = i, i += 1) {
    const a = CAMPUS[i]
    const b = CAMPUS[j]
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) {
      result = !result
    }
  }
  return result
}

function nearRoad(x: number, y: number, distance: number): boolean {
  for (const road of ROADS) {
    for (let i = 0; i < road.length - 1; i += 1) {
      const a = road[i]
      const b = road[i + 1]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy)))
      const px = a.x + t * dx
      const py = a.y + t * dy
      if ((x - px) ** 2 + (y - py) ** 2 < distance * distance) return true
    }
  }
  return false
}

function rectPoints(x: number, y: number, w: number, d: number): Point[] {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + d },
    { x, y: y + d },
  ]
}

let seed = 20261019
function random(): number {
  seed = (seed * 1664525 + 1013904223) >>> 0
  return seed / 4294967296
}
function range(min: number, max: number): number {
  return min + (max - min) * random()
}

function buildScene(): SceneData {
  const campusPoints = CAMPUS.map((p) => project(p.x, p.y, 0))
  const campusPath = polyPath(campusPoints)

  const outerBuildings: RenderOuterBuilding[] = []
  for (let gx = -80; gx < 1080; gx += 30) {
    for (let gy = -80; gy < 1000; gy += 27) {
      if (inside(gx, gy) || random() > 0.64) continue
      const x = gx + range(-4, 4)
      const y = gy + range(-4, 4)
      const w = range(13, 24)
      const d = range(9, 18)
      if (inside(x, y) || inside(x + w, y) || inside(x + w, y + d) || inside(x, y + d)) continue
      const h = range(3, 10)
      const base = rectPoints(x, y, w, d)
      const bs = base.map((p) => project(p.x, p.y, 0))
      const ts = base.map((p) => project(p.x, p.y, h))
      const scx = bs.reduce((sum, p) => sum + p.x, 0) / 4
      const scy = bs.reduce((sum, p) => sum + p.y, 0) / 4
      if (scx < -40 || scx > MAP_W + 40 || scy < -40 || scy > MAP_H + 40) continue
      outerBuildings.push({
        id: `outer-${gx}-${gy}`,
        sides: [0, 1, 2, 3].map((i) => {
          const j = (i + 1) % 4
          return {
            d: polyPath([bs[i], bs[j], ts[j], ts[i]]),
            fill: i % 2 ? '#CDD9DE' : '#D3DEE3',
          }
        }),
        top: polyPath(ts),
      })
    }
  }

  const rawBuildings: Array<{
    x: number
    y: number
    w: number
    d: number
    h: number
    tall: boolean
    roof: boolean
    tone: number
  }> = []

  for (let gx = 236; gx < 900; gx += 38) {
    for (let gy = 58; gy < 816; gy += 34) {
      if (random() > 0.9) continue
      const x = gx + range(-5, 4)
      const y = gy + range(-4, 4)
      const cx = x + range(8, 19)
      const cy = y + range(7, 17)
      if (!inside(cx, cy) || nearRoad(cx, cy, 16)) continue
      const w = range(18, 32)
      const d = range(11, 22)
      if (!inside(x, y) || !inside(x + w, y) || !inside(x + w, y + d) || !inside(x, y + d)) continue
      const tall = random() > 0.82
      rawBuildings.push({
        x,
        y,
        w,
        d,
        h: tall ? range(42, 74) : range(12, 38),
        tall,
        roof: random() > 0.78,
        tone: random(),
      })
    }
  }

  rawBuildings.push(
    { x: 430, y: 392, w: 56, d: 34, h: 52, tall: true, roof: true, tone: 0.2 },
    { x: 610, y: 318, w: 44, d: 30, h: 64, tall: true, roof: true, tone: 0.7 },
    { x: 512, y: 648, w: 62, d: 32, h: 34, tall: false, roof: true, tone: 0.4 },
  )
  rawBuildings.sort((a, b) => a.y + a.d - (b.y + b.d))

  const sideColors = ['#9FB2BA', '#93A7B0', '#A9BBC2', '#98ACB5']
  const topColors = ['#BBCAD1', '#C3D1D7', '#C9D6DB', '#B5C5CD']

  const buildings: RenderBuilding[] = rawBuildings.map((building, index) => {
    const base = rectPoints(building.x, building.y, building.w, building.d)
    const bs = base.map((p) => project(p.x, p.y, 0))
    const ts = base.map((p) => project(p.x, p.y, building.h))
    const shadow = polyPath(bs.map((p) => ({ x: p.x + 6, y: p.y + 4 })))
    const glass = building.tone > 0.84
    const topFill = glass
      ? '#B0CBD2'
      : building.tall
        ? topColors[2]
        : building.roof
          ? topColors[1]
          : topColors[Math.floor(building.tone * 3)]
    const bands: RenderBuilding['bands'] = []
    if (building.h > 24) {
      const fractions = building.tall ? [0.38, 0.66] : [0.55]
      fractions.forEach((fraction) => {
        const a = {
          x: bs[3].x + (ts[3].x - bs[3].x) * fraction,
          y: bs[3].y + (ts[3].y - bs[3].y) * fraction,
        }
        const c = {
          x: bs[2].x + (ts[2].x - bs[2].x) * fraction,
          y: bs[2].y + (ts[2].y - bs[2].y) * fraction,
        }
        bands.push({ x1: a.x, y1: a.y, x2: c.x, y2: c.y })
      })
    }
    let seam: RenderBuilding['seam']
    if (building.tall) {
      const a = {
        x: bs[3].x + (ts[3].x - bs[3].x) * 0.62,
        y: bs[3].y + (ts[3].y - bs[3].y) * 0.62,
      }
      const c = {
        x: bs[2].x + (ts[2].x - bs[2].x) * 0.62,
        y: bs[2].y + (ts[2].y - bs[2].y) * 0.62,
      }
      const mid = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 }
      const baseMid = { x: (bs[3].x + bs[2].x) / 2, y: (bs[3].y + bs[2].y) / 2 }
      seam = { x1: mid.x, y1: mid.y, x2: baseMid.x, y2: baseMid.y }
    }
    let roof: RenderBuilding['roof']
    if (building.roof) {
      const center = project(building.x + building.w * 0.5, building.y + building.d * 0.5, building.h)
      roof = { x: center.x - 2.5, y: center.y - 2, w: 5, h: 4 }
    }
    return {
      id: `building-${index}`,
      shadow,
      sides: [0, 1, 2, 3].map((i) => {
        const j = (i + 1) % 4
        return {
          d: polyPath([bs[i], bs[j], ts[j], ts[i]]),
          fill: sideColors[i],
        }
      }),
      top: {
        d: polyPath(ts),
        fill: topFill,
        stroke: glass ? '#6399A3' : '#748D97',
        strokeWidth: glass ? 0.7 : 0.5,
        glass,
      },
      bands,
      seam,
      roof,
    }
  })

  const coverage: CoverageShape[] = BASE_STATIONS.map((station) => {
    const gradient =
      station.id === 'bs-04' || station.id === 'bs-06'
        ? 'covAmber'
        : station.id === 'bs-07'
          ? 'covBlue'
          : station.id === 'bs-01'
            ? 'covTeal'
            : 'covCyan'
    const color = gradient === 'covAmber' ? '#B45309' : gradient === 'covBlue' ? '#2563EB' : '#0F766E'
    const radius = station.id === 'bs-07' ? 196 : 214
    const pathPoints: ScreenPoint[] = []
    const ringPoints: string[] = []
    for (let i = 0; i < 40; i += 1) {
      const angle = (i / 40) * Math.PI * 2
      pathPoints.push(project(station.x + Math.cos(angle) * radius, station.y + Math.sin(angle) * radius * 0.72, 0))
    }
    ;[0.6, 0.8, 0.96].forEach((fraction) => {
      const ring: ScreenPoint[] = []
      for (let i = 0; i < 40; i += 1) {
        const angle = (i / 40) * Math.PI * 2
        ring.push(project(station.x + Math.cos(angle) * radius * fraction, station.y + Math.sin(angle) * radius * fraction * 0.72, 0))
      }
      ringPoints.push(polyPath(ring))
    })
    return {
      id: `coverage-${station.id}`,
      path: polyPath(pathPoints),
      color,
      gradient,
      rings: ringPoints,
    }
  })

  const roads: RoadShape[] = ROADS.map((road, index) => ({
    id: `road-${index}`,
    path: linePath(road.map((p) => project(p.x, p.y, 0))),
  }))

  const baseStations: BaseStationShape[] = BASE_STATIONS.map((station) => ({
    ...station,
    screen: project(station.x, station.y, 0),
    color: station.id === 'bs-04' || station.id === 'bs-06' ? '#B45309' : '#0F6B78',
    showLabel: ['bs-01', 'bs-03', 'bs-05', 'bs-07'].includes(station.id),
    labelBelow: station.id === 'bs-03',
  }))

  const routeAir = smoothPath(ROUTE.map((p) => project(p.x, p.y, 54)))
  const routeGround = smoothPath(ROUTE.map((p) => project(p.x, p.y, 0)))
  const waypoints: SceneData['waypoints'] = [0, 3, 6, 8, 10, 12].map((index, order) => {
    const point = project(ROUTE[index].x, ROUTE[index].y, 54)
    return {
      x: point.x,
      y: point.y,
      kind: order === 0 ? 'start' : order === 5 ? 'end' : 'mid',
    }
  })

  const drones: DroneShape[] = DRONES.map((drone) => ({
    ...drone,
    screen: project(drone.x, drone.y, drone.z),
    ground: project(drone.x, drone.y, 0),
  }))

  const nfz = [
    { x: 690, y: 120 }, { x: 800, y: 140 }, { x: 812, y: 226 }, { x: 744, y: 250 }, { x: 672, y: 210 },
  ].map((p) => project(p.x, p.y, 0))

  return {
    campusPath,
    nfzPath: polyPath(nfz),
    nfzLabel: project(756, 104, 0),
    outerBuildings,
    buildings,
    coverage,
    roads,
    baseStations,
    routeAir,
    routeGround,
    waypoints,
    drones,
    labels: [
      { x: 600, y: 92, text: '五山校区 · SCUT', size: 8, opacity: 0.7, spacing: 1.6 },
      { x: 728, y: 316, text: '东区教学楼', size: 7.2, opacity: 0.65, spacing: 1.1 },
      { x: 536, y: 426, text: '图书馆', size: 7, opacity: 0.6, spacing: 0.8 },
      { x: 802, y: 476, text: '东门', size: 6.8, opacity: 0.56, spacing: 0.8 },
      { x: 430, y: 175, text: '北门', size: 6.8, opacity: 0.54, spacing: 0.8 },
    ],
  }
}

export const SCENE = buildScene()

export function getDroneScreen(id: string): ScreenPoint | undefined {
  return SCENE.drones.find((drone) => drone.id === id)?.screen
}

export function getScenePolygonPoints(points: Point[]): string {
  return pointString(points)
}
