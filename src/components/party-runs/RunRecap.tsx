import { useId, useMemo, useState } from 'react'
import { ArrowUpRight, Clock3, MapPin, RotateCcw } from 'lucide-react'
import { getPartyRunInsights } from '../../lib/party-run-comparison'
import type { PartyRunLogWindow } from '../../lib/party-run-log'
import { RunTime, RunTimelineTrack } from './RunTimeline'
import { formatRunDuration, runAreaName } from './run-display'
import type { PartyRunReview } from './usePartyRuns'
import { useRunTimelineCursor, visitAtTime } from './useRunTimelineCursor'

const pageSize = 6

export function RunRecap({ summary, window, preview = false }: {
  summary: PartyRunReview
  window?: PartyRunLogWindow
  preview?: boolean
}) {
  const [visibleMaps, setVisibleMaps] = useState(preview ? 4 : pageSize)
  const [selectedMap, setSelectedMap] = useState<number>()
  const inspectorId = useId()
  const cursor = useRunTimelineCursor()
  const activity = useMemo(() => summary.source === 'client_log' ? getPartyRunInsights(summary, window) : undefined, [summary, window])
  if (summary.source === 'manual') {
    return (
      <div className="runs-manual">
        <Clock3 size={22} aria-hidden="true" />
        <p><strong>{summary.reported_map_count} maps · {summary.reported_minutes} minutes in maps</strong> · Manual recap</p>
        <p>The recorder entered these totals.</p>
      </div>
    )
  }

  if (!activity?.maps.length) return null
  const count = activity.maps.length

  const indices = new Map(summary.maps.map((map, index) => [map.visits, index]))
  const longestMap = Math.max(...activity.maps.map(map => map.milliseconds))
  const selection = selectedMap === undefined ? undefined : activity.maps.find(map => indices.get(map.visits) === selectedMap)
  const inMapsPercent = activity.elapsed ? Math.round(Math.min(100, activity.inMaps / activity.elapsed * 100)) : undefined
  const focusedVisit = visitAtTime(activity.visits, cursor.time)

  return (
    <div className="runs-recap">
      <figure className="runs-activity" aria-label="Map activity">
        <figcaption className="runs-activity-heading">
          <div>
            <p className="runs-activity-title">Map activity</p>
            <p className="runs-activity-stat"><strong>{count}</strong> {count === 1 ? 'map' : 'maps'} <span>in {formatRunDuration(activity.elapsed)}</span></p>
          </div>
          <div className="runs-pace">
            <Clock3 size={17} aria-hidden="true" />
            <span><strong>{formatRunDuration(activity.median)}</strong> median per map</span>
          </div>
        </figcaption>
        {activity.elapsed > 0 && (
          <div className="runs-chart">
            <p className="text-xs text-default-600">Visit duration</p>
            <RunTimelineTrack start={activity.startedAt} end={activity.finishedAt} visits={activity.visits} activeMap={selectedMap}
              profile cursor={cursor} name="Map activity timeline" onSelect={time => {
                const visit = visitAtTime(activity.visits, time)
                if (visit) setSelectedMap(visit.mapIndex)
              }} />
            <div className="run-chart-readout" role="region" aria-label="Timeline details">
              {cursor.time === undefined ? (
                <p>Explore the timeline. Select a visit to keep its details in view.</p>
              ) : (
                <>
                  <p><RunTime value={cursor.time} /> <strong>{focusedVisit ? runAreaName(focusedVisit.area) : 'Outside tracked visits'}</strong></p>
                  {focusedVisit && <p>
                    <RunTime value={focusedVisit.start} /> – <RunTime value={focusedVisit.end} />
                    {' · '}{formatRunDuration(focusedVisit.end - focusedVisit.start)}
                    {focusedVisit.level !== undefined && ` · Area level ${focusedVisit.level}`}
                  </p>}
                </>
              )}
            </div>
          </div>
        )}
        <dl className="runs-allocation">
          <div className="runs-observed">
            <dt>Time in maps</dt>
            <dd>
              <strong>{formatRunDuration(activity.inMaps)}</strong>
              {inMapsPercent !== undefined && <span>{inMapsPercent}% of run</span>}
            </dd>
          </div>
          <div>
            <dt>Outside tracked visits</dt>
            <dd>
              <strong>{formatRunDuration(activity.betweenVisits)}</strong>
              {inMapsPercent !== undefined && <span>{100 - inMapsPercent}% of run</span>}
            </dd>
          </div>
        </dl>
      </figure>

      <section className="runs-breakdown" aria-label="Map breakdown">
        <div className="runs-breakdown-heading">
          <h4>Map breakdown</h4>
          {activity.returns > 0 && (
            <span><RotateCcw size={14} aria-hidden="true" /> {activity.returns} {activity.returns === 1 ? 'return visit' : 'return visits'}</span>
          )}
        </div>
        <div className="runs-inspection">
          <div className="min-w-0">
            <ul className="runs-map-list">
              {activity.maps.slice(0, visibleMaps).map(map => {
                const index = indices.get(map.visits)!
                return (
                  <li key={index}>
                    <button type="button" className="runs-map-row" aria-pressed={selectedMap === index} aria-controls={inspectorId}
                      onClick={() => {
                        setSelectedMap(index)
                        const firstVisit = activity.visits.find(visit => visit.mapIndex === index)
                        if (firstVisit) cursor.pin(Math.floor((firstVisit.start + firstVisit.end) / 2))
                      }}>
                      <MapPin className="runs-map-icon" size={17} aria-hidden="true" />
                      <span className="min-w-0">
                        <strong className="block wrap-anywhere">{runAreaName(map.area)}</strong>
                        <span className="runs-map-meta">
                          <RunTime value={map.start} />
                          {map.area_level !== undefined && <span>Area level {map.area_level}</span>}
                          {map.visits.length > 1 && <span>{map.visits.length} visits</span>}
                        </span>
                      </span>
                      <span className="runs-map-duration">
                        {formatRunDuration(map.milliseconds)}
                        <span aria-hidden="true"><i style={{ width: `${longestMap ? map.milliseconds / longestMap * 100 : 0}%` }} /></span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
            {visibleMaps < count && <button type="button" className="button button--ghost min-h-11"
              onClick={() => setVisibleMaps(current => current + pageSize)}>Show more maps</button>}
          </div>
          <div className="runs-inspector" id={inspectorId} role="region" aria-label="Map visits">
            {selection ? (
              <div key={selectedMap} className="runs-inspector-content">
                <h5>{runAreaName(selection.area)} visits</h5>
                <ol>
                  {[...selection.visits].sort((a, b) => a.started_at.localeCompare(b.started_at)).map((visit, index) => {
                    const start = Date.parse(visit.started_at)
                    const end = Date.parse(visit.ended_at)
                    return (
                      <li key={visit.started_at}>
                        <span>{index === 0 ? 'Entry' : `Return ${index}`}</span>
                        <span><RunTime value={start} /> – <RunTime value={end} /></span>
                        <strong>{formatRunDuration(end - start)}</strong>
                      </li>
                    )
                  })}
                </ol>
              </div>
            ) : <p className="runs-inspector-hint"><ArrowUpRight size={17} aria-hidden="true" /> Select a map to inspect its visits.</p>}
            <span className="sr-only" aria-live="polite">{selection ? `${runAreaName(selection.area)}: ${selection.visits.length} visits shown.` : ''}</span>
          </div>
        </div>
      </section>
    </div>
  )
}
