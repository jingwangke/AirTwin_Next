const beijingTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

export function jobTimeMillis(value: string | undefined): number {
  // Older responses may be timezone-less or even inconsistent between SSE and REST.
  // Never infer a zone from the browser, or silently display an ambiguous time.
  return typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)
    ? Date.parse(value) : NaN
}

export function formatJobTime(value: string | undefined, showSeconds = false): string | undefined {
  const time = jobTimeMillis(value)
  if (!Number.isFinite(time)) return undefined
  const { year, month, day, hour, minute, second } = Object.fromEntries(beijingTime.formatToParts(time).map(part => [part.type, part.value]))
  return `${year}-${month}-${day} ${hour}:${minute}${showSeconds ? `:${second}` : ''}`
}
