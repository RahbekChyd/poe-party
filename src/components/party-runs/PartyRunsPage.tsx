import { useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ChevronDown } from 'lucide-react'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useActiveGroupContext, useGroupMembers, type GroupMember } from '../../hooks/useGroups'
import type { PartyRunLogReview } from '../../lib/party-run-log'
import { DashboardNotice, DashboardPage, DashboardPageHeader } from '../ui/dashboard'
import { RunComparison } from './RunComparison'
import { RunLogReview, RunRecap } from './RunLogReview'
import { usePartyRunAction, usePartyRuns, type PartyRunSession } from './usePartyRuns'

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
        {members.map(({ user, gameplay_role }) => {
          const checked = participants.includes(user.id)
          return (
            <label key={user.id} className="flex min-h-8 items-center gap-2 text-sm">
              <input type="checkbox" checked={checked} disabled={!checked && selected.length >= 6}
                onChange={() => setParticipants((current) => checked
                  ? current.filter((id) => id !== user.id)
                  : [...current, user.id])} />
              {user.display_name ?? user.poe_account_name}
              {gameplay_role ? ` · ${gameplay_role}` : ''}
            </label>
          )
        })}
      </fieldset>
      <label className="flex max-w-sm flex-col gap-1 text-sm font-medium">
        Run recorder
        <select value={recorder} disabled={!selected.length || busy}
          className="rounded-lg border border-control bg-content1 p-2"
          onChange={(event) => setRecorderId(event.target.value)}>
          {selected.map(({ user }) => (
            <option key={user.id} value={user.id}>{user.display_name ?? user.poe_account_name}</option>
          ))}
        </select>
      </label>
      <p className="text-sm text-default-600">Choose one to six party members.</p>
      <button type="submit" className="button button--primary" disabled={busy || !selected.length}>
        Start run
      </button>
    </form>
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
  const [comparisonId, setComparisonId] = useState<string>()
  const canOrganize = role === 'admin' || role === 'editor'
  const current = sessions.data?.find((session) => session.status === 'active' || session.status === 'review')
  const recorder = current?.recorder_id === user?.id
  const recorderMember = members?.find((member) => member.user.id === current?.recorder_id)?.user
  const history = sessions.data?.filter((session) => session.status === 'completed') ?? []
  const firstRun = !current && !history.length
  const favoriteSetup = mostPlayedSetup(history)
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
        <section className="space-y-4 rounded-xl border border-divider bg-content1 p-5" aria-labelledby="run-heading">
          <div className="space-y-1">
            <h2 id="run-heading" className="text-lg font-semibold">
              {current?.status === 'active' ? 'Run in progress' : current ? 'Review run' : startHeading}
            </h2>
            <p className="text-sm text-default-600">
              {league}{current?.strategy_context?.name ? ` · ${current.strategy_context.name}` : ''}
            </p>
          </div>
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
                    onSave={(summary) => action.mutate({ kind: 'save', id: current.id, summary })} />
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
                    onSuccess: () => {
                      importAttempt.current = undefined
                      setImportRevision((revision) => revision + 1)
                    },
                  })
                }}
              />
              {importRevision > 0 && action.isSuccess && action.variables?.kind === 'import' && (
                <p role="status" className="text-sm">Run recap saved. <a className="text-brand-readable underline-offset-4 hover:underline"
                  href="#run-history-heading">View run history</a></p>
              )}
              <details className="border-t border-divider pt-2">
                <summary className="min-h-11 cursor-pointer py-3 text-sm text-brand-readable">
                  Record a timed run or enter a manual recap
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
      {sessions.isSuccess && <section className="space-y-3" aria-labelledby="run-history-heading">
        <h2 id="run-history-heading" className="text-lg font-semibold">Run history</h2>
        {favoriteSetup && <p className="text-sm text-default-600">
          Most-played setup in recent logs · {favoriteSetup.name} · {favoriteSetup.maps} {favoriteSetup.maps === 1 ? 'map' : 'maps'}
        </p>}
        {history.length === 0 && <p className="text-sm text-default-600">Saved recaps will appear here.</p>}
        {history.map((session) => {
          const comparing = comparisonId === session.id
          const comparisonPanelId = `run-comparison-${session.id}`
          return (
            <article key={session.id} className="min-w-0 space-y-2 rounded-xl border border-divider bg-content1 p-4">
              <h3 className="font-semibold wrap-anywhere">{session.strategy_context?.name ?? 'Party mapping'}</h3>
              <p className="text-sm text-default-600">
                {new Date(session.started_at).toLocaleString()}
                {session.review_summary?.source === 'manual' &&
                  ` · ${session.participant_ids.length} ${session.participant_ids.length === 1 ? 'player' : 'players'}`}
                {session.finished_at ? ` · ${Math.round((Date.parse(session.finished_at) - Date.parse(session.started_at)) / 60_000)} min elapsed` : ''}
              </p>
              {session.review_summary && <RunRecap summary={session.review_summary} />}
              {session.review_summary?.source === 'client_log' && user && (
                <>
                  <button
                    type="button"
                    className="button button--secondary mt-1 min-h-11 gap-2"
                    aria-expanded={comparing}
                    aria-controls={comparing ? comparisonPanelId : undefined}
                    onClick={() => setComparisonId(comparing ? undefined : session.id)}
                  >
                    Compare teammate logs
                    <ChevronDown size={16} aria-hidden="true" className={comparing ? 'rotate-180' : undefined} />
                  </button>
                  {comparing && (
                    <div id={comparisonPanelId}>
                      <RunComparison key={user.id} run={session} userId={user.id} members={members} />
                    </div>
                  )}
                </>
              )}
            </article>
          )
        })}
      </section>}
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
