export const radioMetrics = {
  rssDbm: { label: '接收功率 RSS', unit: 'dBm', low: -120, high: -40 },
  sinrDb: { label: 'SINR', unit: 'dB', low: -20, high: 30 },
  interferencePowerW: { label: '干扰功率', unit: 'dBm', low: -120, high: -40 },
  communicationRisk: { label: '通信风险', unit: '', low: 0, high: 2 },
} as const
export type RadioMetric = keyof typeof radioMetrics
export const riskLabels = ['低风险', '中风险', '高风险'] as const
export const riskColors = ['#35a16b', '#dfa42b', '#c74042'] as const
export const darkRiskColors = ['#5b9a7d', '#be974f', '#c36d70'] as const
export const oldLayerNotice = '此历史结果未包含该图层。可在任务配置中按相同高度和网格重新计算。'

function displayValue(metric: RadioMetric, value: number) {
  return metric === 'interferencePowerW' ? value === 0 ? -Infinity : 10 * Math.log10(value) + 30 : value
}

export function radioRampColor(ratio: number, dark = false) {
  return `hsl(${240 - 240 * ratio}, ${dark ? 47 : 65}%, ${dark ? 57 : 48}%)`
}

export function radioColor(metric: RadioMetric, value: number, dark = false) {
  if (metric === 'communicationRisk') return (dark ? darkRiskColors : riskColors)[value]
  return radioRampColor(radioMetricRatio(metric,value),dark)
}

export function radioMetricRatio(metric: RadioMetric, value: number) {
  const { low, high } = radioMetrics[metric]
  return Math.max(0, Math.min(1, (displayValue(metric, value) - low) / (high - low)))
}

// Fixed geometry ranges across layers and jobs. The display legend is separate.
const surfaceRanges = {
  rssDbm: [-110, -25],
  interferencePowerW: [-110, -25],
  sinrDb: [-20, 35],
} as const

export function radioSurfaceRatio(metric: RadioMetric, value: number) {
  if (metric === 'communicationRisk') return radioMetricRatio(metric, value)
  const [low, high] = surfaceRanges[metric]
  const t = (displayValue(metric, value) - low) / (high - low)
  // Linear in the working range, with soft tails to keep extreme readings
  // from creating either an abrupt plateau or a very tall spike.
  if (t < 0) return .1 * Math.exp(8 * t)
  if (t > 1) return 1 - .1 * Math.exp(-8 * (t - 1))
  return .1 + .8 * t
}

export function radioProbe(metric: RadioMetric, value: number | null | undefined) {
  const { label, unit } = radioMetrics[metric]
  if (value == null) return label + '：未知（无有效样本）'
  if (metric === 'communicationRisk') return label + '：' + riskLabels[value]
  if (metric === 'interferencePowerW' && value === 0) return label + '：无采样干扰（0 W）'
  return `${label} ${displayValue(metric, value).toFixed(2)} ${unit}`
}
