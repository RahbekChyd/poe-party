import { useId, useMemo, type MouseEvent } from 'react'
import { CartesianGrid, ComposedChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Text, XAxis, YAxis, getNiceTickValues, usePlotArea } from 'recharts'
import { cn } from '../../lib/utils'
import { formatRunDuration, runAreaName } from './run-display'
import { visitAtTime, type RunTimelineCursor, type TimelineInterval, type TimelineVisit } from './useRunTimelineCursor'

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' })
const chartMargin = { top: 4, right: 2, bottom: 0, left: 0 }

const laneMargin = { top: 0, right: 0, bottom: 0, left: 0 }

function TimelineScrubber({ start, end, visits, name, cursor, onSelect }: {
  start: number
  end: number
  visits: TimelineVisit[]
  name: string
  cursor: RunTimelineCursor
  onSelect?: (time: number) => void
}) {
  const plot = usePlotArea()
  const hintId = useId()
  if (!plot || !plot.width || !plot.height) return null

  const time = cursor.time ?? start
  const visit = visitAtTime(visits, time)

  function timeAtPointer(event: MouseEvent<SVGRectElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    const fraction = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width))
    return Math.round(start + fraction * (end - start))
  }

  function pin(time: number) {
    cursor.pin(time)
    onSelect?.(time)
  }

  return (
    <>
      <desc id={hintId}>Use left and right arrow keys to explore visits. Enter pins the time. Escape clears it.</desc>
      <rect x={plot.x} y={plot.y} width={plot.width} height={plot.height}
        className="run-chart-scrubber" fill="transparent" tabIndex={0} role="slider" aria-orientation="horizontal"
        aria-label={name} aria-describedby={hintId}
        aria-valuemin={0} aria-valuemax={end - start} aria-valuenow={time - start}
        aria-valuetext={visit
          ? `${clock.format(time)} · ${runAreaName(visit.area)} · ${formatRunDuration(visit.end - visit.start)} visit`
          : `${clock.format(time)} · Outside tracked visits`}
        onPointerMove={event => {
          if (event.pointerType !== 'touch') cursor.preview(timeAtPointer(event))
        }}
        onPointerLeave={() => cursor.preview(undefined)}
        onBlur={() => cursor.preview(undefined)}
        onClick={event => pin(timeAtPointer(event))}
        onKeyDown={event => {
          const { key } = event
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter', ' ', 'Escape'].includes(key)) return
          event.preventDefault()
          if (key === 'Escape') {
            cursor.clear()
            return
          }
          if (key === 'Enter' || key === ' ') {
            pin(time)
            return
          }
          const visible = visits.filter(candidate => candidate.start < end && candidate.end > start)
          const backward = key === 'ArrowLeft' || key === 'ArrowDown'
          const currentIndex = visible.findIndex(candidate => candidate.end > time)
          const index = currentIndex === -1 ? visible.length : currentIndex
          const next = key === 'Home' ? visible[0] : key === 'End' ? visible[visible.length - 1]
            : cursor.time === undefined ? visible[backward ? visible.length - 1 : 0]
            : visible[Math.max(0, Math.min(visible.length - 1, index + (backward ? -1 : visit ? 1 : 0)))]
          if (next) cursor.preview(Math.floor((Math.max(start, next.start) + Math.min(end, next.end)) / 2))
        }} />
    </>
  )
}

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

export function RunTimelineTrack({ start, end, visits, activeMap, overlaps, profile = false, cursor, name, onSelect }: {
  start: number
  end: number
  visits: TimelineVisit[]
  activeMap?: number
  overlaps?: TimelineInterval[]
  profile?: boolean
  cursor: RunTimelineCursor
  name: string
  onSelect?: (time: number) => void
}) {
  const elapsed = end - start
  const longestVisit = profile ? Math.max(1000, ...visits.map(visit => visit.end - visit.start)) : 1
  const durationUnit = longestVisit >= 60_000 ? 60_000 : 1000
  const durationTicks = profile ? getNiceTickValues([0, longestVisit / durationUnit], 3).map(tick => tick * durationUnit) : []
  const yMax = profile ? Math.max(longestVisit, durationTicks[durationTicks.length - 1] ?? 0) : 1
  const interiorTimes = [0.25, 0.5, 0.75].map(fraction => start + elapsed * fraction)
  const domainEndpoints = [{ time: start, duration: 0 }, { time: end, duration: yMax }]

  const marks = useMemo(() => {
    function intervalBounds(interval: TimelineInterval) {
      const x1 = Math.max(start, interval.start)
      const x2 = Math.min(end, interval.end)
      return x2 > x1 ? { x1, x2 } : undefined
    }

    return <>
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
    </>
  }, [start, end, visits, activeMap, profile, overlaps])
  if (elapsed <= 0) return null

  return (
    <div className={profile ? 'runs-profile-track' : 'run-compare-lane'}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <ComposedChart data={domainEndpoints} margin={profile ? chartMargin : laneMargin} accessibilityLayer={false}>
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
          {!profile && <ReferenceLine y={0.5} stroke="var(--control-edge)" pointerEvents="none" />}
          {marks}
          {cursor.time !== undefined && <ReferenceLine x={cursor.time} stroke="var(--highlight)" strokeDasharray="3 3" pointerEvents="none"
            className="run-chart-cursor" zIndex={102} />}
          <TimelineScrubber start={start} end={end} visits={visits} name={name} cursor={cursor} onSelect={onSelect} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}
