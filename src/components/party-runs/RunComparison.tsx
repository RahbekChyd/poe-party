import { useId, useRef, useState } from 'react'
import { Plus, RefreshCw } from 'lucide-react'
import type { GroupMember } from '../../hooks/useGroups'
import { comparePartyRunLogs, getPartyRunInsights } from '../../lib/party-run-comparison'
import { RunLogReview } from './RunLogReview'
import { RunTime, RunTimelineAxis, RunTimelineTrack } from './RunTimeline'
import { formatRunDuration } from './run-display'
import { usePartyRunAction, usePartyRunContributions, type PartyRunSession } from './usePartyRuns'
import './run-comparison.css'

export function RunComparison({ run, userId, members }: {
  run: PartyRunSession
  userId: string
  members: GroupMember[] | undefined
}) {
  const contributions = usePartyRunContributions(run.group_id, run.id)
  const action = usePartyRunAction(run.group_id)
  const [addingLog, setAddingLog] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const importHeading = useRef<HTMLHeadingElement>(null)
  const headingId = useId()
  const recorderSummary = run.review_summary
  if (recorderSummary?.source !== 'client_log') return null

  const window = run.finished_at ? { started_at: run.started_at, finished_at: run.finished_at } : undefined
  const reports = contributions.data ?? []
  const ownReport = reports.some(report => report.user_id === userId)
  const participants = new Set([...run.participant_ids, ...reports.map(report => report.user_id)])
  const canContribute = run.recorder_id !== userId && (participants.has(userId) || participants.size < 6)
  const rows = [
    { user_id: run.recorder_id, summary: recorderSummary },
    ...reports,
  ].map(report => {
    const user = members?.find(member => member.user.id === report.user_id)?.user
    const recorder = report.user_id === run.recorder_id
    return {
      id: report.user_id,
      name: user?.display_name || user?.poe_account_name || (report.user_id === userId ? 'You' : 'Party member'),
      recorder,
      insights: getPartyRunInsights(report.summary, window),
      comparison: recorder ? undefined : comparePartyRunLogs(recorderSummary, report.summary),
    }
  })
  const { startedAt, finishedAt } = rows[0].insights
  const overlappingMaps = new Set(rows.flatMap(row => row.comparison?.recorderMapIndices ?? []))
  const referenceOverlap = rows.flatMap(row => row.comparison?.overlapIntervals ?? [])

  function closeImport() {
    setAddingLog(false)
    requestAnimationFrame(() => {
      trigger.current?.focus({ preventScroll: true })
      trigger.current?.scrollIntoView({ block: 'nearest' })
    })
  }

  return (
    <section className="min-w-0 space-y-4" aria-labelledby={headingId}>
      <header className="flex min-h-11 flex-wrap items-center justify-between gap-3">
        <h4 id={headingId} className="text-lg font-semibold">Member activity</h4>
        {!addingLog && contributions.isSuccess && canContribute && (
          <button type="button" ref={trigger} className="button button--primary min-h-11 scroll-mt-3 gap-2"
            onClick={() => {
              action.reset()
              setAddingLog(true)
              requestAnimationFrame(() => importHeading.current?.focus())
            }}>
            {ownReport ? <RefreshCw size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
            {ownReport ? 'Replace my log' : 'Add my log'}
          </button>
        )}
      </header>
      {contributions.isPending && <p role="status" className="text-sm text-default-600">Loading teammate logs…</p>}
      {contributions.isError && <p role="alert" className="text-sm text-danger">
        Teammate logs could not be loaded.{' '}
        <button type="button" className="text-brand-readable underline" onClick={() => void contributions.refetch()}>Try again</button>
      </p>}
      {contributions.isSuccess && addingLog && canContribute && (
        <div className="run-compare-stage space-y-4 border-t border-divider pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h5 ref={importHeading} tabIndex={-1} className="font-semibold">{ownReport ? 'Replace your log' : 'Add your log'}</h5>
            <button type="button" className="button button--ghost min-h-11" disabled={action.isPending}
              onClick={closeImport}>Cancel import</button>
          </div>
          <RunLogReview mode="contribution" ownerId={userId} run={run} busy={action.isPending}
            saveError={action.error?.message} onSave={summary => {
              if (summary.source !== 'client_log') return
              action.mutate({ kind: 'contribute', id: run.id, summary }, { onSuccess: closeImport })
            }} />
        </div>
      )}
      {contributions.isSuccess && !addingLog && (
        <div className="run-compare-stage space-y-4">
          {action.isSuccess && <p role="status" className="text-sm text-success">Your log is included in this comparison.</p>}
          <figure className="run-compare-clock space-y-3">
            <figcaption className="space-y-1">
              {reports.length ? (
                <p className="text-xl font-medium leading-tight tracking-tight">
                  <strong className="font-semibold tabular-nums text-highlight">{overlappingMaps.size} of {recorderSummary.maps.length}</strong>{' '}
                  recorder maps have candidate matches
                </p>
              ) : <p className="text-xl font-medium leading-tight tracking-tight">Waiting for a teammate log</p>}
              <p className="text-sm text-default-600">
                {rows.length} {rows.length === 1 ? 'log' : 'logs'} · Map visits on the same clock
              </p>
            </figcaption>
            <div className="run-compare-canvas">
              {finishedAt > startedAt && <div className="run-compare-ruler">
                <RunTimelineAxis start={startedAt} end={finishedAt} />
              </div>}
              <ul className="min-w-0 divide-y divide-divider" aria-label="Member log comparison">
                {rows.map(({ id, name, recorder, insights, comparison }) => {
                  const matchedMaps = comparison?.recorderMapIndices.length ?? 0
                  const first = insights.visits[0]
                  const last = insights.visits[insights.visits.length - 1]
                  const count = insights.maps.length
                  return (
                    <li key={id} className="run-compare-row">
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-semibold wrap-anywhere">{name}</p>
                        <p className="text-xs tabular-nums text-default-600">
                          {recorder && 'Reference · '}{count} {count === 1 ? 'map' : 'maps'} · {formatRunDuration(insights.inMaps)} in maps
                        </p>
                      </div>
                      <div className="min-w-0 space-y-1.5">
                        <RunTimelineTrack start={startedAt} end={finishedAt} visits={insights.visits}
                          overlaps={recorder ? referenceOverlap : comparison?.overlapIntervals ?? []} />
                        <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs tabular-nums text-default-600">
                          {first && last && <p><RunTime value={first.start} /> – <RunTime value={last.end} /></p>}
                          {comparison && <p className={matchedMaps ? 'font-medium text-highlight' : undefined}>
                            {matchedMaps} {matchedMaps === 1 ? 'candidate match' : 'candidate matches'}{matchedMaps > 0 && (
                              <> · {formatRunDuration(comparison.overlappingMilliseconds)} overlap</>
                            )}
                          </p>}
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-default-600" role="group" aria-label="Timeline legend">
              <span className="inline-flex items-center gap-1.5">
                <i className="run-compare-legend-key" data-key="observed" aria-hidden="true" /> Observed in map
              </span>
              {!!reports.length && <span className="inline-flex items-center gap-1.5">
                <i className="run-compare-legend-key" data-key="overlap" aria-hidden="true" /> Candidate overlap
              </span>}
              <span className="inline-flex items-center gap-1.5">
                <i className="run-compare-legend-key" data-key="gap" aria-hidden="true" /> Outside tracked visits
              </span>
            </div>
          </figure>
          <p className="text-sm leading-5 text-default-600">
            {reports.length
              ? 'Candidate matches are simultaneous visits to the same map area, with the same area level when both logs have it. Ambiguous matches are excluded.'
              : 'Teammates can add their own logs to compare map visits.'}
          </p>
        </div>
      )}
    </section>
  )
}
