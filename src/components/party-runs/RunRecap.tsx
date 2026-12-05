import { useState } from 'react'
import { getPartyRunInsights } from '../../lib/party-run-comparison'
import type { PartyRunLogWindow } from '../../lib/party-run-log'
import type { PartyRunReview } from './usePartyRuns'

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' })
const minutes = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 })
const pageSize = 12

function duration(milliseconds: number) {
  return milliseconds > 0 && milliseconds < 60_000
    ? `${Math.max(1, Math.round(milliseconds / 1_000))} sec`
    : `${minutes.format(milliseconds / 60_000)} min`
}

function areaName(area: string) {
  return area.replace(/^MapWorlds/, '').replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim() || area
}

export function RunRecap({ summary, window }: {
  summary: PartyRunReview
  window?: PartyRunLogWindow
}) {
  const [visibleMaps, setVisibleMaps] = useState(pageSize)
  if (summary.source === 'manual') {
    return <p className="text-sm tabular-nums">{summary.reported_map_count} maps · {summary.reported_minutes} minutes in maps · Manual recap</p>
  }

  const insights = getPartyRunInsights(summary, window)
  const count = insights.maps.length
  if (!count) return null
  const shortSummary = `${count} ${count === 1 ? 'map' : 'maps'} · ${duration(insights.inMaps)} in maps`
  const stats = [
    { label: 'Maps detected', value: count },
    { label: 'Time in maps', value: duration(insights.inMaps) },
    { label: 'Outside tracked visits', value: duration(insights.betweenVisits) },
    { label: 'Median per map', value: duration(insights.median) },
  ]

  return (
    <div className="min-w-0 space-y-5">
      <p className="sr-only">{shortSummary}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-divider py-3 sm:grid-cols-4">
        {stats.map(({ label, value }) => (
          <div className="min-w-0" key={label}>
            <dt className="text-sm text-default-600">{label}</dt>
            <dd className="text-xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {insights.elapsed > 0 && (
        <figure className="space-y-2">
          <figcaption className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="font-medium">Map activity</span>
            <span className="text-sm text-default-600 tabular-nums">{duration(insights.elapsed)} elapsed</span>
          </figcaption>
          <div aria-hidden className="relative h-3 overflow-hidden rounded-sm border border-divider bg-default-100">
            {insights.visits.map(({ start, end }, index) => (
              <span key={index} className="absolute inset-y-0 min-w-px bg-accent"
                style={{ left: `${(start - insights.startedAt) * 100 / insights.elapsed}%`, width: `${(end - start) * 100 / insights.elapsed}%` }} />
            ))}
          </div>
          <div className="flex flex-wrap justify-between gap-x-3 text-xs text-default-600 tabular-nums">
            <time dateTime={new Date(insights.startedAt).toISOString()}>{clock.format(insights.startedAt)}</time>
            <time dateTime={new Date(insights.finishedAt).toISOString()}>{clock.format(insights.finishedAt)}</time>
          </div>
          <p className="text-xs text-default-600">Filled segments run from map entry to the next recorded area.</p>
        </figure>
      )}
      <section className="space-y-2" aria-label="Map breakdown">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h3 className="font-medium">Map breakdown</h3>
          {insights.returns > 0 && (
            <span className="text-sm text-default-600 tabular-nums">{insights.returns} {insights.returns === 1 ? 'return visit' : 'return visits'}</span>
          )}
        </div>
        <ul className="divide-y divide-divider border-y border-divider">
          {insights.maps.slice(0, visibleMaps).map(map => (
            <li key={`${map.area}:${map.start}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5 text-sm">
              <div className="min-w-0">
                <p className="font-medium wrap-anywhere">{areaName(map.area)}</p>
                <p className="flex flex-wrap gap-x-2 text-xs text-default-600 tabular-nums">
                  <time dateTime={new Date(map.start).toISOString()}>{clock.format(map.start)}</time>
                  {map.area_level !== undefined && <span>Area level {map.area_level}</span>}
                </p>
                {map.visits.length > 1 && (
                  <details className="mt-1 text-xs text-default-600">
                    <summary className="w-fit cursor-pointer text-brand-readable">{map.visits.length} visits</summary>
                    <ul className="mt-1 space-y-0.5 tabular-nums">
                      {[...map.visits].sort((a, b) => a.started_at.localeCompare(b.started_at)).map(visit => (
                        <li key={visit.started_at}>
                          <time dateTime={visit.started_at}>{clock.format(Date.parse(visit.started_at))}</time>
                          {'–'}
                          <time dateTime={visit.ended_at}>{clock.format(Date.parse(visit.ended_at))}</time>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
              <span className="tabular-nums">{duration(map.milliseconds)}</span>
            </li>
          ))}
        </ul>
        {visibleMaps < count && <button type="button" className="button button--ghost min-h-11"
          onClick={() => setVisibleMaps(current => current + pageSize)}>Show more maps</button>}
      </section>
    </div>
  )
}
