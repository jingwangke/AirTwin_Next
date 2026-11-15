import { defineComponent } from 'vue'
import { radioMetrics, riskLabels, riskColors, darkRiskColors, radioRampColor, type RadioMetric } from '../api/radioMetrics'
import { useLiveDark } from '../composables/liveTheme'

export const RadioMetricSelect = defineComponent((props: { metric: RadioMetric; available?:readonly RadioMetric[]; onChange: (value: RadioMetric) => void }) => () =>
  <label>指标<select value={props.metric} onChange={(e: Event) => props.onChange((e.target as HTMLSelectElement).value as RadioMetric)}>
    {(props.available??Object.keys(radioMetrics) as RadioMetric[]).map(key => {
      const {label,unit}=radioMetrics[key]
      return <option key={key} value={key}>{label}{unit ? ` (${unit})` : ''}</option>
    })}
  </select></label>, {props:['metric','available','onChange']})

export const RadioMetricLegend = defineComponent((props: { metric: RadioMetric }) => {
  const dark=useLiveDark()
  return () => {
  const { low, high, unit } = radioMetrics[props.metric]
  if (props.metric === 'communicationRisk') return <div class="live-actions" aria-label="仿真通信风险图例，非飞行安全评级" title="仿真通信风险，非飞行安全评级">
    {riskLabels.map((label, i) => <span key={label}><span style={{color:(dark.value?darkRiskColors:riskColors)[i]}} aria-hidden="true">■ </span>{label}</span>)}
  </div>
  const ramp=Array.from({length:7},(_,i)=>radioRampColor(i/6,dark.value)).join(',')
  return <div class="radio-overlay-legend"><span>{low}</span><i style={{background:`linear-gradient(to right,${ramp})`}}/><span>{high} {unit}</span></div>
  }
}, {props:['metric']})
