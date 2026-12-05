import { useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ChevronDown, ChevronRight, Clock3, History } from 'lucide-react'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useActiveGroupContext, useGroupMembers, type GroupMember } from '../../hooks/useGroups'
import type { PartyRunLogReview } from '../../lib/party-run-log'
import { DashboardNotice, DashboardPage, DashboardPageHeader } from '../ui/dashboard'
import { RunComparison } from './RunComparison'
import { RunLogReview } from './RunLogReview'
import { RunRecap } from './RunRecap'
import { usePartyRunAction, usePartyRuns, type PartyRunSession } from './usePartyRuns'

const runListDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function runTitle(run: PartyRunSession) {
  return run.strategy_context?.name ?? (run.review_summary?.source === 'manual' ? 'Manual mapping recap' : 'Party mapping')
}

function mostPlayedSetup(history: PartyRunSession[]) {
  const setups = new Map<string, { name: string; maps: number }>()
  for (const { strategy_context: setup, review_summary: review } of history) {
    if (!setup || review?.source !== 'client_log') continue
    const key = `${setup.id}:${setup.setup_cutoff_at}`
    const maps = (setups.get(key)?.maps ?? 0) + review.maps.length
    setups.set(key, { name: setup.name, maps })
  }
  return [...setups.values()].sort((first, second) => second.maps - first.maps)[0]
}

function StartPartyRun({
  userId, members, busy, onStart,
}: {
  userId: string
  members: GroupMember[]
  busy: boolean
  onStart: (recorderId: string, participants: string[]) => void
}) {
  const [participants, setParticipants] = useState([userId])
  const [recorderId, setRecorderId] = useState(userId)
  const selected = members.filter(({ user }) => participants.includes(user.id))
  const recorder = selected.some(({ user }) => user.id === recorderId)
    ? recorderId
    : selected[0]?.user.id ?? ''
  return (
    <form className="space-y-4" onSubmit={(event) => {
      event.preventDefault()
      if (busy || !selected.length) return
      onStart(recorder, selected.map(({ user }) => user.id))
    }}>
      <fieldset className="space-y-2" disabled={busy}>
        <legend className="mb-2 font-semibold">Who is playing?</legend>
        <div className="grid max-w-2xl gap-2 sm:grid-cols-2">
          {members.map(({ user, gameplay_role }) => {
            const checked = participants.includes(user.id)
            return (
              <label key={user.id} className={`flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2 text-sm wrap-anywhere ${checked ? 'border-control bg-selected' : 'border-divider bg-surface'}`}>
                <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={checked} disabled={!checked && selected.length >= 6}
                  onChange={() => setParticipants((current) => checked
                    ? current.filter((id) => id !== user.id)
                    : [...current, user.id])} />
                <span className="min-w-0">{user.display_name ?? user.poe_account_name}
                  {gameplay_role && <span className="text-default-600">{` · ${gameplay_role}`}</span>}
                </span>
              </label>
            )
          })}
        </div>
      </fieldset>
      <label className="flex max-w-sm flex-col gap-1 text-sm font-medium">
        Run recorder
        <select value={recorder} disabled={!selected.length || busy}
          className="min-h-11 w-full rounded-lg border border-control bg-surface px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          onChange={(event) => setRecorderId(event.target.value)}>
          {selected.map(({ user }) => (
            <option key={user.id} value={user.id}>{user.display_name ?? user.poe_account_name}</option>
          ))}
        </select>
      </label>
      <p className="text-sm text-default-600">Choose one to six party members.</p>
      <button type="submit" className="button button--primary min-h-11" disabled={busy || !selected.length}>
        Start run
      </button>
    </form>
  )
}

function RunHistory({ history, selected, members, userId, onSelect }: {
  history: PartyRunSession[]
  selected: PartyRunSession | undefined
  members: GroupMember[] | undefined
  userId: string | undefined
  onSelect: (id: string) => void
}) {
  const [comparisonId, setComparisonId] = useState<string>()
  const favoriteSetup = mostPlayedSetup(history)
  const comparing = selected?.id === comparisonId
  const canCompare = selected?.review_summary?.source === 'client_log' && userId

  return (
    <section className="min-w-0 space-y-3" aria-labelledby="run-history-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="run-history-heading" className="text-xl font-semibold">Run history</h2>
        {favoriteSetup && <p className="min-w-0 text-sm text-default-600 wrap-anywhere">
          Most-played setup · {favoriteSetup.name} · {favoriteSetup.maps} {favoriteSetup.maps === 1 ? 'map' : 'maps'}
        </p>}
      </div>
      {!selected ? (
        <div className="flex items-center gap-3 rounded-xl border border-divider bg-content1 p-4 text-sm text-default-600 sm:p-5">
          <History size={18} className="shrink-0" aria-hidden="true" />
          <p>Saved recaps will appear here.</p>
        </div>
      ) : (
        <div className="grid min-w-0 overflow-hidden rounded-xl border border-divider bg-content1 lg:grid-cols-[minmax(12rem,16rem)_minmax(0,1fr)]">
          <div className="min-w-0 border-b border-divider bg-surface lg:border-b-0 lg:border-r">
            <ul className="max-h-44 divide-y divide-divider overflow-y-auto lg:max-h-[38rem]" aria-label="Saved runs">
              {history.map((session) => (
                <li key={session.id}>
                  <button
                    type="button"
                    className="group flex min-h-14 w-full min-w-0 items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-content1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary aria-pressed:bg-selected"
                    aria-pressed={session.id === selected.id}
                    aria-controls="selected-party-run"
                    onClick={() => onSelect(session.id)}
                  >
                    <span className="min-w-0 space-y-0.5">
                      <span className="block text-sm font-medium wrap-anywhere group-aria-pressed:text-highlight">{runTitle(session)}</span>
                      <time className="block text-xs tabular-nums text-default-600" dateTime={session.started_at}>
                        {runListDate.format(new Date(session.started_at))}
                      </time>
                    </span>
                    <ChevronRight className="hidden shrink-0 text-brand-readable group-aria-pressed:block" size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <article id="selected-party-run" className="min-w-0 space-y-4 p-4 sm:p-5" aria-label="Selected run recap">
            <header className="flex min-w-0 flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <h3 className="text-lg font-semibold wrap-anywhere">{runTitle(selected)}</h3>
                <p className="text-sm tabular-nums text-default-600">
                  <time dateTime={selected.started_at}>{runListDate.format(new Date(selected.started_at))}</time>
                  {selected.review_summary?.source === 'manual' &&
                    ` · ${selected.participant_ids.length} ${selected.participant_ids.length === 1 ? 'player' : 'players'}`}
                </p>
              </div>
              {canCompare && (
                <button
                  type="button"
                  className="button button--secondary min-h-11 gap-2"
                  aria-expanded={comparing}
                  aria-controls={comparing ? 'selected-run-comparison' : undefined}
                  onClick={() => setComparisonId(comparing ? undefined : selected.id)}
                >
                  Compare teammate logs
                  <ChevronDown size={16} aria-hidden="true" className={comparing ? 'rotate-180' : undefined} />
                </button>
              )}
            </header>
            {canCompare && comparing && (
              <div id="selected-run-comparison">
                <RunComparison key={`${selected.id}:${userId}`} run={selected} userId={userId} members={members} />
              </div>
            )}
            {selected.review_summary && <RunRecap key={selected.id} summary={selected.review_summary} window={selected.finished_at
              ? { started_at: selected.started_at, finished_at: selected.finished_at }
              : undefined} />}
          </article>
        </div>
      )}
    </section>
  )
}

function PartyRunWorkspace({ groupId }: { groupId: string }) {
  const { data: user } = useCurrentUser()
  const { group, role, league } = useActiveGroupContext(groupId)
  const roster = useGroupMembers(groupId)
  const members = roster.data
  const sessions = usePartyRuns(groupId)
  const action = usePartyRunAction(groupId)
  const [startId, setStartId] = useState<string>()
  const [importRevision, setImportRevision] = useState(0)
  const importAttempt = useRef<{ id: string; summary: PartyRunLogReview }>(undefined)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [selectedRecap, setSelectedRecap] = useState<string>()
  const canOrganize = role === 'admin' || role === 'editor'
  const current = sessions.data?.find((session) => session.status === 'active' || session.status === 'review')
  const recorder = current?.recorder_id === user?.id
  const recorderMember = members?.find((member) => member.user.id === current?.recorder_id)?.user
  const history = sessions.data?.filter((session) => session.status === 'completed') ?? []
  const firstRun = !current && !history.length
  const selected = history.find(session => session.id === selectedRecap) ?? history[0]
  const startHeading = firstRun ? 'Record your first run' : 'Import a party run'

  return (
    <>
      {sessions.isPending && <p role="status">Loading runs…</p>}
      {sessions.isError && <p role="alert">Runs could not be loaded. <button className="text-brand-readable"
        onClick={() => void sessions.refetch()}>Try again</button></p>}
      {action.isError && <p role="alert" className="text-danger">
        {action.error?.message || 'The run could not be updated. Try again.'}
      </p>}
      {sessions.isSuccess && (
        <section className="min-w-0 space-y-5 rounded-xl border border-divider bg-content1 p-4 sm:p-5" aria-labelledby="run-heading">
          <header className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <h2 id="run-heading" className="text-xl font-semibold">
              {current?.status === 'active' ? 'Run in progress' : current ? 'Review run' : startHeading}
            </h2>
            {league && <p className="min-w-0 rounded-md border border-divider px-2.5 py-1 text-sm text-default-600 wrap-anywhere">
              {league}{current?.strategy_context?.name ? ` · ${current.strategy_context.name}` : ''}
            </p>}
          </header>
          {current ? (
            <>
              <p className="text-sm">
                Started {new Date(current.started_at).toLocaleString()} · {current.participant_ids.length}
                {' '}{current.participant_ids.length === 1 ? 'player' : 'players'}
                {recorderMember ? ` · Recorder: ${recorderMember.display_name ?? recorderMember.poe_account_name}` : ''}
              </p>
              {current.status === 'active' && (recorder || canOrganize) && (
                <p className="text-sm text-default-600">Have the recorder leave the last map before finishing the run.</p>
              )}
              {current.status === 'review' && (
                recorder && current.finished_at ? (
                  <RunLogReview key={current.id} mode="timed" ownerId={current.recorder_id} run={current} busy={action.isPending}
                    onSave={(summary) => action.mutate({ kind: 'save', id: current.id, summary }, {
                      onSuccess: () => setSelectedRecap(current.id),
                    })} />
                ) : <p className="text-sm text-default-600">Waiting for the recorder to save the run recap.</p>
              )}
              {(recorder || canOrganize) && (
                <div className="flex flex-wrap gap-2">
                  {current.status === 'active' && (
                    <button className="button button--primary" disabled={action.isPending}
                      onClick={() => action.mutate({ kind: 'finish', id: current.id })}>Finish run</button>
                  )}
                  {confirmDiscard ? (
                    <>
                      <button className="button button--danger" disabled={action.isPending}
                        onClick={() => action.mutate({ kind: 'discard', id: current.id }, {
                          onSuccess: () => setConfirmDiscard(false),
                        })}>Confirm discard</button>
                      <button className="button button--ghost" disabled={action.isPending}
                        onClick={() => setConfirmDiscard(false)}>Keep run</button>
                    </>
                  ) : <button className="button button--ghost" onClick={() => setConfirmDiscard(true)}>Discard run</button>}
                </div>
              )}
            </>
          ) : canOrganize && user ? (
            <>
              <RunLogReview
                key={`${user.id}:${importRevision}`}
                mode="import"
                ownerId={user.id}
                busy={action.isPending}
                onSave={(summary, window) => {
                  if (summary.source !== 'client_log' || !window) return
                  const attempt = importAttempt.current
                  const id = attempt?.summary === summary ? attempt.id : crypto.randomUUID()
                  importAttempt.current = { id, summary }
                  action.mutate({ kind: 'import', id, window, summary }, {
                    onSuccess: (saved) => {
                      importAttempt.current = undefined
                      setSelectedRecap(saved?.id ?? id)
                      setImportRevision((revision) => revision + 1)
                    },
                  })
                }}
              />
              {importRevision > 0 && action.isSuccess && action.variables?.kind === 'import' && (
                <p role="status" className="text-sm">Run recap saved. <a className="text-brand-readable underline-offset-4 hover:underline"
                  href="#run-history-heading">View run history</a></p>
              )}
              <details className="group border-t border-divider pt-2">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-sm py-2 text-sm font-medium text-brand-readable focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                  <Clock3 size={16} className="shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1">Record a timed run or enter a manual recap</span>
                  <ChevronDown size={16} className="shrink-0 group-open:rotate-180" aria-hidden="true" />
                </summary>
                <div className="space-y-4 pb-1">
                  <p className="text-sm text-default-600">
                    Start before entering the first map. {group?.current_strategy_id ? 'The timed run uses your active strategy.' : ''}
                    {' '}Afterward, finish the run and review <code>Client.txt</code> or enter a recap manually.
                  </p>
                  {members ? (
                    <StartPartyRun userId={user.id} members={members} busy={action.isPending}
                      onStart={(recorderId, participants) => {
                        const id = startId ?? crypto.randomUUID()
                        setStartId(id)
                        action.mutate({ kind: 'start', id, recorderId, participants }, {
                          onSuccess: () => setStartId(undefined),
                        })
                      }} />
                  ) : roster.isError ? (
                    <p role="alert" className="text-sm">Couldn’t load party members. <button className="text-brand-readable"
                      onClick={() => void roster.refetch()}>Try again</button></p>
                  ) : <p role="status" className="text-sm text-default-600">Loading party members…</p>}
                </div>
              </details>
            </>
          ) : !canOrganize ? (
            <p className="text-sm text-default-600">
              An admin or editor can start a run. You can add your log to a saved recap in Run history.
            </p>
          ) : <p role="status" className="text-sm text-default-600">Loading your workspace…</p>}
        </section>
      )}
      {sessions.isSuccess && <RunHistory history={history} selected={selected} members={members} userId={user?.id}
        onSelect={setSelectedRecap} />}
    </>
  )
}

export function PartyRunsPage() {
  const { groupId, capabilities } = useActiveGroupContext()

  return (
    <DashboardPage>
      <DashboardPageHeader title="Party runs" actions={<Link to="/dashboard" className="button button--ghost">Back to Today</Link>} />
      {capabilities?.supportsPartyRuns === false && (
        <DashboardNotice title="Run recording currently supports PoE1">
          Use the workspace switcher to choose a PoE1 workspace.
        </DashboardNotice>
      )}
      {capabilities?.supportsPartyRuns && groupId && <PartyRunWorkspace key={groupId} groupId={groupId} />}
    </DashboardPage>
  )
}
