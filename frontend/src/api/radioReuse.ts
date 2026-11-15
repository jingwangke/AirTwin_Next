export function sameRadioOptions(value:Record<string,unknown>,height:number,grid:number,power:boolean) {
  const known=['heightsM','gridResolutionM','includeSectorPower','samplesPerTx','maxDepth','seed']
  return Object.keys(value).every(k=>known.includes(k)) && Array.isArray(value.heightsM) && value.heightsM.includes(height)
    && (value.gridResolutionM??10)===grid && (value.includeSectorPower??false)===power
    && value.samplesPerTx===undefined && (value.maxDepth??3)===3 && (value.seed??41)===41
}
