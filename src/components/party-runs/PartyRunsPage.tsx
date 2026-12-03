import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useActiveGroupContext, useGroupMembers, type GroupMember } from '../../hooks/useGroups'
import { DashboardPage, DashboardPageHeader } from '../ui/dashboard'
import { RunLogReview, RunRecap } from './RunLogReview'
import { usePartyRunAction, usePartyRunPilot, usePartyRuns, type PartyRunSession } from './usePartyRuns'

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
      onStart(recorder, selected.map(({ user }) => user.id))
    }}>
      <fieldset className="space-y-2" disabled={busy}>
        <legend className="mb-2 font-semibold">Who is playing?</legend>
        {members.map(({ user, gameplay_role }) => {
          const checked = participants.includes(user.id)
          return (
            <label key={user.id} className="flex items-center gap-2 text-sm">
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
      <p className="text-sm text-default-600">Choose 2–6 members. The recorder imports their log after the run.</p>
      <button type="submit" className="button button--primary" disabled={busy || selected.length < 2}>
        Start run
      </button>
    </form>
  )
}

function PartyRunWorkspace({ groupId }: { groupId: string }) {
  const { data: user } = useCurrentUser()
  const { group, role, league } = useActiveGroupContext(groupId)
  const { data: members } = useGroupMembers(groupId)
  const sessions = usePartyRuns(groupId, true, true)
  const action = usePartyRunAction(groupId)
  const [startId, setStartId] = useState<string>()
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const canOrganize = role === 'admin' || role === 'editor'
  const current = sessions.data?.find((session) => session.status === 'active' || session.status === 'review')
  const recorder = current?.recorder_id === user?.id
  const recorderMember = members?.find((member) => member.user.id === current?.recorder_id)?.user
  const history = sessions.data?.filter((session) => session.status === 'completed') ?? []
  const favoriteSetup = mostPlayedSetup(history)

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
              {current?.status === 'active' ? 'Run in progress' : current ? 'Review run' : 'Start a party run'}
            </h2>
            <p className="text-sm text-default-600">
              {league} · {current?.strategy_context?.name ??
                (current ? 'No strategy selected' : group?.current_strategy_id ? 'Uses the active strategy' : 'No active strategy')}
            </p>
          </div>
          {current ? (
            <>
              <p className="text-sm">
                Started {new Date(current.started_at).toLocaleString()} · {current.participant_ids.length} players
                {recorderMember ? ` · Recorder: ${recorderMember.display_name ?? recorderMember.poe_account_name}` : ''}
              </p>
              {current.status === 'active' && (recorder || canOrganize) && (
                <p className="text-sm text-default-600">Have the recorder leave the last map before finishing the run.</p>
              )}
              {current.status === 'review' && (
                recorder && current.finished_at ? (
                  <RunLogReview key={current.id} run={current} busy={action.isPending}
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
          ) : canOrganize && user && members ? (
            <StartPartyRun userId={user.id} members={members} busy={action.isPending}
              onStart={(recorderId, participants) => {
                const id = startId ?? crypto.randomUUID()
                setStartId(id)
                action.mutate({ kind: 'start', id, recorderId, participants }, {
                  onSuccess: () => setStartId(undefined),
                })
              }} />
          ) : <p className="text-sm text-default-600">{canOrganize ? 'Loading party members…' : 'An admin or editor can start a run.'}</p>}
        </section>
      )}
      {sessions.isSuccess && <section className="space-y-3" aria-labelledby="run-history-heading">
        <h2 id="run-history-heading" className="text-lg font-semibold">Run history</h2>
        {favoriteSetup && <p className="text-sm text-default-600">
          Most-played setup in recent logs · {favoriteSetup.name} · {favoriteSetup.maps} {favoriteSetup.maps === 1 ? 'map' : 'maps'}
        </p>}
        {history.length === 0 && <p className="text-sm text-default-600">Saved recaps will appear here.</p>}
        {history.map((session) => (
          <article key={session.id} className="space-y-2 rounded-xl border border-divider bg-content1 p-4">
            <h3 className="font-semibold">{session.strategy_context?.name ?? 'Party mapping'}</h3>
            <p className="text-sm text-default-600">
              {new Date(session.started_at).toLocaleString()} · {session.participant_ids.length} players
              {session.finished_at ? ` · ${Math.round((Date.parse(session.finished_at) - Date.parse(session.started_at)) / 60_000)} min elapsed` : ''}
            </p>
            {session.review_summary && <RunRecap summary={session.review_summary} />}
          </article>
        ))}
      </section>}
    </>
  )
}

export function PartyRunsPage() {
  const { groupId, game, isSolo } = useActiveGroupContext()
  const availableGroup = game === 'poe1' && !isSolo ? groupId : null
  const pilot = usePartyRunPilot(availableGroup)

  return (
    <DashboardPage>
      <DashboardPageHeader title="Party runs" actions={<Link to="/dashboard" className="button button--ghost">Back to Today</Link>} />
      {pilot.isPending && availableGroup ? <p role="status">Checking pilot access…</p> : null}
      {pilot.isError ? <p role="alert">Run access could not be checked. <button className="text-brand-readable"
        onClick={() => void pilot.refetch()}>Try again</button></p> : null}
      {(!availableGroup || pilot.data === false) && (
        <p className="text-default-600">
          {availableGroup
            ? 'Your party needs an invitation to the run-recording pilot to start and review runs.'
            : 'Run recording is available to shared PoE1 workspaces in the pilot.'}
        </p>
      )}
      {availableGroup && pilot.data && <PartyRunWorkspace key={availableGroup} groupId={availableGroup} />}
    </DashboardPage>
  )
}
