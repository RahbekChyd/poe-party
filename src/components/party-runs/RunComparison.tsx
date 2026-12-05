import { useId, useState } from 'react'
import { Plus, Users } from 'lucide-react'
import type { GroupMember } from '../../hooks/useGroups'
import { comparePartyRunLogs, summarizePartyRunLog } from '../../lib/party-run-comparison'
import { RunLogReview } from './RunLogReview'
import { usePartyRunAction, usePartyRunContributions, type PartyRunSession } from './usePartyRuns'

function minutes(milliseconds: number) {
  return `${(milliseconds / 60_000).toLocaleString(undefined, { maximumFractionDigits: 1 })} min`
}

function clock(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

export function RunComparison({ run, userId, members }: {
  run: PartyRunSession
  userId: string
  members: GroupMember[] | undefined
}) {
  const contributions = usePartyRunContributions(run.group_id, run.id)
  const action = usePartyRunAction(run.group_id)
  const [addingLog, setAddingLog] = useState(false)
  const headingId = useId()
  const recorderSummary = run.review_summary
  if (recorderSummary?.source !== 'client_log') return null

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
      totals: summarizePartyRunLog(report.summary),
      comparison: recorder ? undefined : comparePartyRunLogs(recorderSummary, report.summary),
    }
  })
  const overlappingMaps = new Set(rows.flatMap(row => row.comparison?.recorderMapIndices ?? []))

  return (
    <section className="min-w-0 space-y-4 border-t border-divider pt-4" aria-labelledby={headingId}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h4 id={headingId} className="flex items-center gap-2 text-base font-semibold">
          <Users size={16} aria-hidden="true" />
          Member activity
        </h4>
        {contributions.isSuccess && canContribute && (
          <button type="button" className="button button--secondary min-h-11 gap-2" aria-expanded={addingLog} disabled={action.isPending}
            onClick={() => {
              action.reset()
              setAddingLog(!addingLog)
            }}>
            {!addingLog && <Plus size={16} aria-hidden="true" />}
            {addingLog ? 'Cancel import' : ownReport ? 'Replace my log' : 'Add my log'}
          </button>
        )}
      </header>
      {contributions.isPending && <p role="status" className="text-sm text-default-600">Loading teammate logs…</p>}
      {contributions.isError && <p role="alert" className="text-sm text-danger">
        Teammate logs could not be loaded.{' '}
        <button type="button" className="text-brand-readable underline" onClick={() => void contributions.refetch()}>Try again</button>
      </p>}
      {contributions.isSuccess && (
        <>
          <dl className="grid grid-cols-2 gap-3 border-y border-divider py-3 sm:flex sm:gap-8">
            <div>
              <dt className="text-sm text-default-600">Member logs</dt>
              <dd className="text-base font-semibold tabular-nums">{rows.length}</dd>
            </div>
            <div>
              <dt className="text-sm text-default-600">Maps with overlap</dt>
              <dd className="text-base font-semibold tabular-nums">{overlappingMaps.size} of {recorderSummary.maps.length}</dd>
            </div>
          </dl>
          <ul className="min-w-0 divide-y divide-divider rounded-lg border border-divider" aria-label="Member log comparison">
            {rows.map(({ id, name, recorder, totals, comparison }) => {
              const matchedMaps = comparison?.recorderMapIndices.length ?? 0
              return (
                <li key={id} className="grid min-w-0 gap-3 px-3 py-3 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] sm:items-center">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-medium wrap-anywhere">{name}</p>
                    {totals.firstVisit !== undefined && totals.lastVisit !== undefined && (
                      <p className="text-sm text-default-600 tabular-nums">
                        {recorder && 'Recorder · '}
                        <time dateTime={new Date(totals.firstVisit).toISOString()}>{clock(totals.firstVisit)}</time>
                        {'–'}
                        <time dateTime={new Date(totals.lastVisit).toISOString()}>{clock(totals.lastVisit)}</time>
                      </p>
                    )}
                  </div>
                  <dl className="grid min-w-0 grid-cols-[auto_auto_minmax(0,1fr)] gap-x-4 text-sm tabular-nums">
                    <div><dt className="text-default-600">Maps</dt><dd className="font-medium">{totals.maps}</dd></div>
                    <div><dt className="text-default-600">In maps</dt><dd className="font-medium">{minutes(totals.milliseconds)}</dd></div>
                    {comparison && <div>
                      <dt className="text-default-600">Overlap</dt>
                      <dd className="font-medium">{matchedMaps} {matchedMaps === 1 ? 'map' : 'maps'} · {minutes(comparison.overlappingMilliseconds)}</dd>
                    </div>}
                  </dl>
                </li>
              )
            })}
          </ul>
          <p className="text-sm leading-5 text-default-600">
            {reports.length
              ? 'Overlap counts visits to the same map area at the same time. Ambiguous matches are excluded.'
              : 'Teammates can add their own logs to compare map visits.'}
          </p>
        </>
      )}
      {contributions.isSuccess && canContribute && addingLog && (
        <div className="space-y-3 border-t border-divider pt-4">
          <RunLogReview mode="contribution" ownerId={userId} run={run} busy={action.isPending} onSave={summary => {
            if (summary.source !== 'client_log') return
            action.mutate({ kind: 'contribute', id: run.id, summary }, { onSuccess: () => setAddingLog(false) })
          }} />
          {action.isError && <p role="alert" className="text-sm text-danger">
            {action.error?.message || 'Your log could not be added. Try again.'}
          </p>}
        </div>
      )}
    </section>
  )
}
