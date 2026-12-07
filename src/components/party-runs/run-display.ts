const minutes = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 })

export function runAreaName(area: string) {
  return area.replace(/^MapWorlds/, '').replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim() || area
}

export function formatRunDuration(milliseconds: number) {
  return milliseconds > 0 && milliseconds < 60_000
    ? `${Math.max(1, Math.round(milliseconds / 1_000))} sec`
    : `${minutes.format(milliseconds / 60_000)} min`
}
