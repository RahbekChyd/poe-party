import { CartesianGrid, ComposedChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Text, XAxis, YAxis, getNiceTickValues } from 'recharts'
import { cn } from '../../lib/utils'
import { formatRunDuration } from './run-display'

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' })
const chartMargin = { top: 4, right: 2, bottom: 0, left: 0 }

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
  const longestVisit = profile ? Math.max(1000, ...visits.map(visit => visit.end - visit.start)) : 1
  const durationUnit = longestVisit >= 60_000 ? 60_000 : 1000
  const durationTicks = profile ? getNiceTickValues([0, longestVisit / durationUnit], 3).map(tick => tick * durationUnit) : []
  const yMax = profile ? Math.max(longestVisit, durationTicks[durationTicks.length - 1] ?? 0) : 1
  const interiorTimes = [0.25, 0.5, 0.75].map(fraction => start + elapsed * fraction)
  const domainEndpoints = [{ time: start, duration: 0 }, { time: end, duration: yMax }]

  function intervalBounds(interval: ClockInterval) {
    const from = Math.max(start, interval.start)
    const to = Math.min(end, interval.end)
    return to > from ? { x1: from, x2: to } : undefined
  }

  return (
    <div aria-hidden className={profile ? 'runs-profile-track' : 'run-compare-lane'}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <ComposedChart data={domainEndpoints} margin={profile ? chartMargin : { top: 0, right: 0, bottom: 0, left: 0 }} accessibilityLayer={false}>
          <CartesianGrid stroke="var(--separator)" verticalValues={interiorTimes} horizontal={profile} horizontalValues={durationTicks} />
          <XAxis type="number" dataKey="time" domain={[start, end]} allowDataOverflow hide={!profile}
            axisLine={{ stroke: 'var(--separator)' }} tickLine={false} height={24} interval={0}
            ticks={elapsed >= 120_000 ? [start, interiorTimes[1], end] : [start, end]}
            tick={({ x, y, payload }) => {
              const time = Number(payload.value)
              const edge = time === start ? 'start' : time === end ? 'end' : undefined
              return <Text x={x} y={y} textAnchor={edge ?? 'middle'} verticalAnchor="start"
                className={cn('runs-chart-tick', !edge && 'hidden sm:inline')}>{clock.format(time)}</Text>
            }} />
          <YAxis type="number" dataKey="duration" domain={[0, yMax]} allowDataOverflow hide={!profile}
            axisLine={false} tickLine={false} width={48} ticks={durationTicks} interval={0}
            tick={({ x, y, payload }) => (
              <Text x={x} y={y} textAnchor="end" verticalAnchor="middle" className="runs-chart-tick">
                {formatRunDuration(Number(payload.value))}
              </Text>
            )} />
          {!profile && <ReferenceLine y={0.5} stroke="var(--control-edge)" />}
          {visits.map(visit => {
            const bounds = intervalBounds(visit)
            if (!bounds) return null
            const emphasized = activeMap === visit.mapIndex
            return <ReferenceArea key={visit.start} {...bounds}
              y1={profile ? 0 : 0.24} y2={profile ? visit.end - visit.start : 0.76}
              radius={2} fillOpacity={1} strokeWidth={0.75}
              className={profile ? cn('runs-profile-visit',
                emphasized && 'runs-profile-visit--active', activeMap !== undefined && !emphasized && 'runs-profile-visit--muted') : 'run-compare-visit'} />
          })}
          {overlaps?.map((interval, index) => {
            const bounds = intervalBounds(interval)
            return bounds && <ReferenceArea key={index} {...bounds} y1={0.24} y2={0.76}
              fillOpacity={1} strokeWidth={1} className="run-compare-overlap" zIndex={101} />
          })}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}
