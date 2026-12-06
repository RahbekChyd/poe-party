import { cn } from '../../lib/utils'

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' })

type ClockInterval = { start: number; end: number }

export function RunTime({ value }: { value: number }) {
  const date = new Date(value)
  return <time dateTime={date.toISOString()}>{clock.format(date)}</time>
}

export function RunTimelineAxis({ start, end }: { start: number; end: number }) {
  return (
    <div className="relative flex items-center justify-between gap-2 text-xs tabular-nums text-default-600">
      <RunTime value={start} />
      {end - start >= 120_000 && (
        <span className="absolute left-1/2 hidden -translate-x-1/2 sm:inline"><RunTime value={(start + end) / 2} /></span>
      )}
      <RunTime value={end} />
    </div>
  )
}

export function RunTimelineTrack({ start, end, visits, activeMap, overlaps, profile = false }: {
  start: number
  end: number
  visits: (ClockInterval & { mapIndex: number })[]
  activeMap?: number
  overlaps?: ClockInterval[]
  profile?: boolean
}) {
  const elapsed = end - start
  if (elapsed <= 0) return null
  const longestVisit = profile ? Math.max(1, ...visits.map(visit => visit.end - visit.start)) : 1

  function intervalStyle(interval: ClockInterval) {
    const from = Math.max(start, interval.start)
    const to = Math.min(end, interval.end)
    if (to <= from) return undefined
    return { left: `${(from - start) * 100 / elapsed}%`, width: `${(to - from) * 100 / elapsed}%` }
  }

  return (
    <div aria-hidden className={cn('relative overflow-hidden', overlaps && 'run-compare-lane',
      profile && 'runs-profile-track', !overlaps && !profile && 'h-8 rounded-md border border-control bg-background')}>
      {[25, 50, 75].map(tick => (
        <span key={tick} className="absolute inset-y-0 border-l border-divider" style={{ left: `${tick}%` }} />
      ))}
      {visits.map(visit => {
        const style = intervalStyle(visit)
        if (!style) return null
        const emphasized = activeMap === visit.mapIndex
        return (
          <span key={visit.start}
            className={cn('absolute min-w-px', overlaps && 'run-compare-visit', profile && 'runs-profile-visit',
              !overlaps && !profile && 'inset-y-1.5 rounded-sm bg-accent',
              emphasized && !profile && 'inset-y-1 ring-1 ring-inset ring-foreground',
              activeMap !== undefined && !emphasized && 'opacity-30')}
            data-active={emphasized ? '' : undefined}
            style={profile ? { ...style, height: `${Math.max(12, (visit.end - visit.start) / longestVisit * 78)}%` } : style}
          />
        )
      })}
      {overlaps?.map((interval, index) => {
        const style = intervalStyle(interval)
        return style && <span key={index} className="run-compare-overlap absolute min-w-px" style={style} />
      })}
    </div>
  )
}
