import { useId, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { usePartyFinderLeagueDirectory } from '../party-finder/usePartyFinder'
import { RunRankingEntry } from './RunRankingEntry'
import { usePartyRunPilot, usePartyRunPilotAction, usePartyRunWeekly } from './usePartyRunPilot'
import { usePartyRunRankingEntry } from './usePartyRunRankings'

export const runPilotControl = 'min-h-11 w-full min-w-0 rounded-lg border border-control bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'
export const runPilotPanel = 'min-w-0 space-y-3 rounded-xl border border-divider bg-content1 p-4 sm:p-5'

const weekDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const weekDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })

function offsetDay(day: string, days: number) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
}

function weekRange(day: string) {
  const start = new Date(day)
  const end = new Date(offsetDay(day, 6))
  const startFormat = start.getUTCFullYear() === end.getUTCFullYear() ? weekDay : weekDate
  return `${startFormat.format(start)} – ${weekDate.format(end)}`
}

function currentWeek() {
  const now = new Date()
  return offsetDay(now.toISOString().slice(0, 10), -((now.getUTCDay() + 6) % 7))
}

export function RunPilotError({ message, retry }: { message: string; retry?: () => void }) {
  return <p role="alert" className="text-sm text-danger">
    {message}{retry && <> <button type="button" className="button button--ghost min-h-11" onClick={retry}>Try again</button></>}
  </p>
}

export function WeeklyMapsPanel({ groupId, isAdmin, runNames }: {
  groupId: string
  isAdmin: boolean
  runNames: ReadonlyMap<string, string>
}) {
  const thisWeek = currentWeek()
  const [selectedWeek, setSelectedWeek] = useState(thisWeek)
  const [confirmLeave, setConfirmLeave] = useState(false)
  const heading = useId()
  const optInTrigger = useRef<HTMLButtonElement>(null)
  const { data, isPending, isError, refetch } = usePartyRunWeekly(groupId, selectedWeek)
  const rankingAdmin = isAdmin && !!data?.opted_in
  const directory = usePartyFinderLeagueDirectory(null, { enabled: rankingAdmin })
  const ranking = usePartyRunRankingEntry(groupId, selectedWeek, rankingAdmin && !directory.isPending)
  const weekChoices = Array.from(new Set([
    thisWeek, offsetDay(thisWeek, -7), selectedWeek, ...(ranking.data?.available_weeks ?? []),
  ])).sort().reverse()
  const action = usePartyRunPilotAction(groupId)

  function closeLeave() {
    setConfirmLeave(false)
    requestAnimationFrame(() => optInTrigger.current?.focus())
  }

  return <section className={runPilotPanel} aria-labelledby={heading}>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id={heading} className="text-xl font-semibold">Weekly maps</h2>
        <p className="mt-1 text-sm text-default-600">Workspace totals and session confirmations.</p>
      </div>
      {data && isAdmin && !confirmLeave && (
        <button type="button" ref={optInTrigger} className="button button--secondary min-h-11" disabled={action.isPending} onClick={() => {
          action.reset()
          if (data.opted_in) setConfirmLeave(true)
          else action.mutate({ kind: 'opt-in', enabled: true })
        }}>{data.opted_in ? 'Leave weekly pilot' : 'Join weekly pilot'}</button>
      )}
    </header>
    {isPending && <p role="status" className="text-sm text-default-600">Loading weekly maps…</p>}
    {isError && <RunPilotError message="Weekly maps could not be loaded." retry={() => void refetch()} />}
    {data && !data.opted_in && <p className="text-sm text-default-600">
      {isAdmin ? 'Join to count sessions after two teammates confirm their shared maps.' : 'A workspace admin can join the weekly pilot.'}
    </p>}
    {(isPending || data?.opted_in) && (
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        {data?.opted_in && <dl className="flex flex-wrap gap-x-6 gap-y-2">
          <div className="flex flex-col-reverse">
            <dt className="text-sm text-default-600">Maps confirmed</dt>
            <dd className="text-2xl font-semibold tabular-nums">{data.maps}</dd>
          </div>
          <div className="flex flex-col-reverse">
            <dt className="text-sm text-default-600">Sessions confirmed</dt>
            <dd className="text-2xl font-semibold tabular-nums">{data.sessions}</dd>
          </div>
        </dl>}
        <label className="grid w-full max-w-56 gap-1 text-sm font-medium">
          Week
          <select className={runPilotControl} value={selectedWeek} onChange={(event) => setSelectedWeek(event.target.value)}>
            {weekChoices.map(week => <option value={week} key={week}>{weekRange(week)} (UTC)</option>)}
          </select>
        </label>
      </div>
    )}
    {data?.opted_in && <>
      <p className="text-sm text-default-600">
        {data.shared_this_week && data.shared_previous_week ? 'Shared recaps saved in both weeks.'
          : data.shared_this_week ? 'Shared recap saved in the selected week.'
          : data.shared_previous_week ? 'Shared recap saved in the previous week.'
          : 'No shared recaps saved in these two weeks.'}
      </p>
      {data.pending_session_ids.length > 0 ? (
        <ul aria-label="Sessions awaiting confirmation" className="divide-y divide-divider border-t border-divider">
          {data.pending_session_ids.map(id => <li key={id} className="flex flex-wrap items-center justify-between gap-x-3 py-1">
            <span className="min-w-0 text-sm wrap-anywhere">{runNames.get(id) ?? 'Saved run'}</span>
            <Link to="/dashboard/runs" search={{ run: id, view: 'compare' }} className="inline-flex min-h-11 items-center text-sm text-brand-readable hover:underline">
              Review shared maps
            </Link>
          </li>)}
        </ul>
      ) : <p className="text-sm text-default-600">{data.sessions ? 'All submitted sessions are confirmed.' : 'No sessions have been submitted this week.'}</p>}
      {rankingAdmin && ranking.data && <RunRankingEntry key={selectedWeek} groupId={groupId} weekStart={selectedWeek} entry={ranking.data} />}
    </>}
    {confirmLeave && <div className="space-y-2 border-t border-divider pt-3">
      <p className="text-sm">Leaving withdraws your workspace’s pilot results.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="button button--secondary min-h-11" disabled={action.isPending}
          onClick={() => action.mutate({ kind: 'opt-in', enabled: false }, { onSuccess: closeLeave })}>
          Confirm leaving
        </button>
        <button type="button" className="button button--ghost min-h-11" disabled={action.isPending} onClick={closeLeave}>Cancel</button>
      </div>
    </div>}
    {action.isError && <RunPilotError message={action.error.message || 'The weekly pilot could not be updated.'} />}
    {action.isSuccess && action.variables.kind === 'opt-in' && <p role="status" className="text-sm text-success">{action.variables.enabled ? 'Your workspace joined the weekly pilot.' : 'Your workspace left the weekly pilot.'}</p>}
  </section>
}

type PilotScore = NonNullable<ReturnType<typeof usePartyRunPilot>['data']>

function SharedMapsTally({ groupId, runId, pilot, recorderMaps, onSaved }: {
  groupId: string; runId: string; pilot: PilotScore; recorderMaps: number; onSaved: () => void
}) {
  const [draft, setDraft] = useState<{ evidence: string; value: string }>()
  const action = usePartyRunPilotAction(groupId)
  const confirming = pilot.can_confirm && !!pilot.revision
  const evidence = `${pilot.score_status}:${pilot.revision ?? ''}:${pilot.map_count ?? ''}`
  const tally = draft?.evidence === evidence ? draft.value : ''
  const validTally = tally !== '' && Number.isInteger(Number(tally)) && Number(tally) >= 1 && Number(tally) <= recorderMaps

  if (!confirming && !pilot.can_submit) return null
  return <form className="space-y-2" onSubmit={event => {
    event.preventDefault()
    if (!validTally || action.isPending) return
    const mapCount = Number(tally)
    if (confirming && pilot.revision) action.mutate({ kind: 'confirm', id: runId, mapCount, revision: pilot.revision }, { onSuccess: onSaved })
    else action.mutate({ kind: 'submit', id: runId, mapCount }, { onSuccess: onSaved })
  }}>
    <div className="flex flex-wrap items-end gap-2">
      <label className="grid w-full max-w-40 gap-1 text-sm font-medium">
        Shared maps tally
        <input type="number" min="1" max={recorderMaps} step="1" inputMode="numeric" required className={runPilotControl}
          value={tally} disabled={action.isPending} onChange={event => {
            if (action.isError) action.reset()
            setDraft({ evidence, value: event.target.value })
          }} />
      </label>
      <button type="submit" className="button button--primary min-h-11" disabled={!validTally || action.isPending}>
        {action.isPending ? 'Saving…' : confirming ? 'Confirm shared maps' : pilot.score_status === 'confirmed' ||
          pilot.score_status === 'pending' ? 'Update shared maps' : 'Submit shared maps'}
      </button>
    </div>
    {action.isError && <RunPilotError message={action.error.message || 'The shared maps tally could not be saved.'} />}
  </form>
}

export function SharedMapsPanel({ groupId, runId, recorderMaps, ownMaps, isRecorder }: {
  groupId: string
  runId: string
  recorderMaps: number
  ownMaps?: number
  isRecorder: boolean
}) {
  const heading = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const query = usePartyRunPilot(groupId, runId)
  const action = usePartyRunPilotAction(groupId)
  const pilot = query.data
  const [withdrawing, setWithdrawing] = useState(false)

  if (query.isError) return <RunPilotError message="Shared maps could not be loaded." retry={() => void query.refetch()} />
  if (!pilot?.opted_in) return null

  const status = pilot.score_status === 'confirmed' ? `${pilot.map_count} shared maps confirmed.`
    : pilot.score_status === 'pending' ? 'Waiting for a teammate to confirm.'
    : pilot.score_status === 'withdrawn' ? 'Result withdrawn.'
    : 'Two teammates need to agree on the shared maps tally.'

  function focusHeading() {
    requestAnimationFrame(() => headingRef.current?.focus({ preventScroll: true }))
  }

  return <section className={runPilotPanel} aria-labelledby={heading}>
    <header>
      <h5 id={heading} ref={headingRef} tabIndex={-1} className="font-semibold">Shared maps</h5>
      <p role="status" className="mt-1 text-sm text-default-600">{status}</p>
    </header>
    <dl className="flex flex-wrap gap-x-5 gap-y-2 text-sm tabular-nums">
      <div><dt className="text-default-600">Recorder maps</dt><dd className="font-semibold">{recorderMaps}</dd></div>
      {ownMaps !== undefined && <div><dt className="text-default-600">Your imported maps</dt><dd className="font-semibold">{ownMaps}</dd></div>}
      {pilot.candidate_maps != null && <div><dt className="text-default-600">Your candidate matches</dt><dd className="font-semibold">{pilot.candidate_maps}</dd></div>}
      {pilot.map_count != null && pilot.score_status === 'pending' && <div>
        <dt className="text-default-600">Recorder tally</dt><dd className="font-semibold">{pilot.map_count}</dd>
      </div>}
    </dl>
    {isRecorder && pilot.score_status === 'none' && !pilot.can_submit && <p className="text-sm text-default-600">
      To submit a tally, save the details of a run with at least two players.{' '}
      <Link to="/dashboard/runs" search={{ run: runId }} className="text-brand-readable underline">Open recap</Link>
    </p>}
    {pilot.score_status === 'pending' && pilot.candidate_maps != null && pilot.candidate_maps !== pilot.map_count && (
      <p className="text-sm text-default-600">Your candidate matches differ from the recorder’s tally. Compare visits before submitting a corrected tally or replacing a log.</p>
    )}
    <SharedMapsTally groupId={groupId} runId={runId} pilot={pilot} recorderMaps={recorderMaps} onSaved={focusHeading} />
    {pilot.can_withdraw && <div className="flex flex-wrap items-center gap-2">
      {withdrawing ? <>
        <button type="button" className="button button--secondary min-h-11" disabled={action.isPending}
          onClick={() => action.mutate({ kind: 'withdraw', id: runId }, { onSuccess: () => { setWithdrawing(false); focusHeading() } })}>Confirm withdrawal</button>
        <button type="button" className="button button--ghost min-h-11" disabled={action.isPending} onClick={() => setWithdrawing(false)}>Cancel</button>
      </> : <button type="button" className="button button--ghost min-h-11" onClick={() => setWithdrawing(true)}>Withdraw result</button>}
    </div>}
    {action.isError && <RunPilotError message={action.error.message || 'The result could not be withdrawn.'} />}
  </section>
}
