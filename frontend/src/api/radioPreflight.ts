import limits from '../../../compute/radio_limits.json'
export interface RadioScene {
  bounds: { widthM:number; lengthM:number; maxAltitudeM:number }
  baseStations: { sectors: unknown[] }[]
}
export function radioPreflight(scene:RadioScene, heightsText:string, gridText:string, includeSectorPower:boolean) {
  const pieces=heightsText.trim().split(/[,，\s]+/)
  const heights=pieces.map(Number), grid=Number(gridText)
  const sectors=scene.baseStations.reduce((sum,s)=>sum+s.sectors.length,0)
  if(!heightsText.trim() || heights.length>5 || heights.some(h=>!Number.isFinite(h)||h<.1||h>scene.bounds.maxAltitudeM))throw new Error(`高度需为 1–5 个数，范围 0.1–${scene.bounds.maxAltitudeM} 米`)
  if(new Set(heights).size!==heights.length)throw new Error('高度不能重复')
  if(!Number.isFinite(grid)||grid<1||grid>1000)throw new Error('网格间距需在 1–1000 米之间')
  if(sectors<1||sectors>32)throw new Error('无线计算要求 1–32 个扇区，请检查场景基站配置')
  const count=(g:number)=>Math.ceil(scene.bounds.widthM/g)*Math.ceil(scene.bounds.lengthM/g)*heights.length
  const cells=count(grid), powerValues=includeSectorPower?cells*sectors:0
  const valid=(g:number)=>count(g)<=limits.maxCells && (!includeSectorPower||count(g)*sectors<=limits.maxSectorValues)
  let suggested:number|null=null
  if(!valid(grid))for(let g=Math.ceil(grid);g<=1000;g++)if(valid(g)){suggested=g;break}
  return {options:{heightsM:heights,gridResolutionM:grid,includeSectorPower},cells,powerValues,sectors,suggested,
    limits, warning:cells>limits.warnCells||powerValues>limits.warnSectorValues?'较大规模任务：计算和结果加载可能较慢，请确认后运行；可随时申请取消。':null,
    estimatedMb:Math.ceil((cells*160+powerValues*25)/1000000),
    error:cells>limits.maxCells?`总网格数超过安全上限 ${limits.maxCells.toLocaleString()}，请增大网格间距`:powerValues>limits.maxSectorValues?`分扇区功率值超过安全上限 ${limits.maxSectorValues.toLocaleString()}，请增大网格间距`:null}
}
