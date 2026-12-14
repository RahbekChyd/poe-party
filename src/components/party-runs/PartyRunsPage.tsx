import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, ArrowUpRight, Clock3, FileUp, Map as MapIcon, Route } from 'lucide-react'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useActiveGroupContext, useGroupMembers, type GroupMember } from '../../hooks/useGroups'
import type { PartyRunLogReview } from '../../lib/party-run-log'
import { cn } from '../../lib/utils'
import { DashboardNotice, DashboardPage, DashboardPageHeader } from '../ui/dashboard'
import { RunComparison } from './RunComparison'
import { RunLogReview } from './RunLogReview'
import { RunLootEstimate } from './RunLootEstimate'
import { RunManualReview } from './RunManualReview'
import { RunSharedSetupPanel } from './RunSharedSetupPanel'
import { RunDetailsPanel, RunPerformanceComparison } from './RunPerformanceComparison'
import { WeeklyMapsPanel } from './RunPilotPanels'
import { RunRecap } from './RunRecap'
import { usePartyRunAction, usePartyRuns, usePartyRunSession, type PartyRunReview, type PartyRunSession } from './usePartyRuns'
import './party-runs.css'

const runListDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const runClock = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' })
const viewLinkClass = 'runs-view-link'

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

type RunSelection = { run?: string; view?: 'compare' | 'compare-runs'; against?: string }
type RunView = { selectedId?: string; compare: boolean; compareRuns?: boolean; comparisonId?: string }

function RunPeriod({ run }: { run: PartyRunSession }) {
  const started = new Date(run.started_at)
  const finished = run.finished_at ? new Date(run.finished_at) : undefined
  const endsSameDay = finished?.toDateString() === started.toDateString()
  return (
    <span className="tabular-nums">
      <time dateTime={run.started_at}>{runListDate.format(started)}</time>
      {finished && <> – <time dateTime={run.finished_at ?? undefined}>{(endsSameDay ? runClock : runListDate).format(finished)}</time></>}
    </span>
  )
}

function RunHistory({ history, selectedId, compare, compareRuns, comparisonId, savedId, members, userId, canOrganize, lookup }: RunView & {
  history: PartyRunSession[]
  savedId?: string
  members?: GroupMember[]
  userId?: string
  canOrganize: boolean
  lookup?: ReturnType<typeof usePartyRunSession>
}) {
  const selected = selectedId ? history.find(run => run.id === selectedId) ?? lookup?.data : history[0]
  const favoriteSetup = mostPlayedSetup(history)
  const canCompare = !!userId && selected?.review_summary?.source === 'client_log'
  const showCompare = compare && !!selectedId && canCompare
  const showCompareRuns = !!compareRuns && !!selectedId && canCompare
  const navigate = useNavigate({ from: '/dashboard/runs' })
  const heading = useRef<HTMLHeadingElement>(null)
  const listHeading = useRef<HTMLHeadingElement>(null)
  const historyList = useRef<HTMLUListElement>(null)
  const previousSelection = useRef<string>(undefined)
  const historyPosition = useRef<{ id: string; top: number }>(undefined)
  const hasSelection = !!selectedId && !!selected
  const displayedResult = hasSelection ? selectedId : undefined

  useEffect(() => {
    if (displayedResult) {
      heading.current?.focus()
    } else if (previousSelection.current) {
      const row = Array.from(historyList.current?.querySelectorAll<HTMLAnchorElement>('[data-run-id]') ?? [])
        .find(link => link.dataset.runId === previousSelection.current)
      const returnTarget = row ?? listHeading.current
      const scroller = historyList.current?.closest<HTMLElement>('.workspace-reading')
      if (scroller && historyPosition.current?.id === previousSelection.current) {
        scroller.scrollTop = historyPosition.current.top
        returnTarget?.focus({ preventScroll: true })
      } else {
        returnTarget?.focus()
      }
      historyPosition.current = undefined
    }
    previousSelection.current = displayedResult
  }, [displayedResult])

  return (
    <section className="min-w-0 space-y-3" aria-labelledby="run-history-heading">
      <div className={cn('flex flex-wrap items-baseline justify-between gap-2', hasSelection && 'sr-only @min-[48rem]:not-sr-only @min-[48rem]:flex')}>
        <h2 id="run-history-heading" ref={listHeading} tabIndex={-1} className="text-xl font-semibold">Run history</h2>
        {favoriteSetup && <p className="min-w-0 text-sm text-default-600 wrap-anywhere">
          Most-played setup · {favoriteSetup.name} · {favoriteSetup.maps} {favoriteSetup.maps === 1 ? 'map' : 'maps'}
        </p>}
      </div>
      {selectedId && !selected && (
        lookup?.isPending ? <p role="status" className="text-sm text-default-600">Loading selected recap…</p> :
        lookup?.isError ? <DashboardNotice title="Recap could not be loaded">
          <button type="button" className="button button--ghost min-h-11" onClick={() => void lookup.refetch()}>Try again</button>
        </DashboardNotice> : <DashboardNotice title="Recap unavailable">
          This run isn’t in your current workspace’s history.{' '}
          <Link to="/dashboard/runs" search={{}} className="text-brand-readable underline">Go to run history</Link>
        </DashboardNotice>
      )}
      {!history.length && !selected ? (
        <div className="border-divider bg-content1 flex items-start gap-3 rounded-lg border p-4 sm:p-5">
          <Route size={22} className="text-brand-readable shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-foreground font-semibold">No saved runs yet</p>
            <p className="text-default-600 mt-1 text-sm">Saved recaps will appear here with their mapping totals and run times.</p>
          </div>
        </div>
      ) : (
        <div className="grid min-w-0 items-start gap-5 @min-[48rem]:grid-cols-[minmax(12rem,14.5rem)_minmax(0,1fr)]">
          <ul ref={historyList}
            className={cn('runs-history-list @min-[48rem]:max-h-[38rem] @min-[48rem]:overflow-auto',
              hasSelection && 'hidden @min-[48rem]:block')}
            aria-label="Saved runs">
            {history.map(run => {
              const summary = run.review_summary
              const count = summary?.source === 'client_log' ? summary.maps.length : summary?.reported_map_count
              return (
                <li key={run.id}>
                  <Link to="/dashboard/runs" search={{ run: run.id }} data-run-id={run.id}
                    activeOptions={{ exact: true }} aria-current={hasSelection && run.id === selected?.id ? 'true' : undefined}
                    onClick={(event) => {
                      const scroller = event.currentTarget.closest<HTMLElement>('.workspace-reading')
                      if (scroller && !hasSelection) historyPosition.current = { id: run.id, top: scroller.scrollTop }
                    }}
                    data-preview={!hasSelection && run.id === selected?.id ? '' : undefined}
                    className="runs-history-link">
                    <span className="runs-history-icon" aria-hidden="true">
                      {summary?.source === 'manual' ? <Clock3 size={16} /> : <MapIcon size={16} />}
                    </span>
                    <span className="min-w-0 space-y-1">
                      <span className="block wrap-anywhere text-sm font-semibold">
                        {runTitle(run)}
                      </span>
                      <span className="block text-xs text-default-600"><RunPeriod run={run} /></span>
                      <span className="block text-xs text-default-600">
                        {summary?.source === 'manual' ? 'Manual recap' : summary ? 'Client log' : 'Run recap'}
                        {count === undefined ? '' : ` · ${count} ${count === 1 ? 'map' : 'maps'}`}
                      </span>
                    </span>
                    <ArrowUpRight className="runs-history-arrow" size={15} aria-hidden="true" />
                  </Link>
                </li>
              )
            })}
          </ul>
          {selected && (
            <article id="selected-party-run" aria-label="Selected run recap"
              className={cn('runs-report', !hasSelection && 'hidden @min-[48rem]:block')}>
              <Link to="/dashboard/runs" search={{}} activeOptions={{ exact: true }}
                className="button button--ghost -ml-2 min-h-11 @min-[48rem]:hidden">
                <ArrowLeft size={16} aria-hidden="true" /> Run history
              </Link>
              <header className="runs-report-heading">
                <h3 ref={heading} tabIndex={-1} className="wrap-anywhere">{runTitle(selected)}</h3>
                <p className="mt-1 text-sm text-default-600">
                  <RunPeriod run={selected} />
                  {' · '}{selected.participant_ids.length} recorded {selected.participant_ids.length === 1 ? 'participant' : 'participants'}
                </p>
                {savedId === selected.id && hasSelection && <p role="status" className="mt-2 text-sm text-success">Run recap saved.</p>}
              </header>
              {canCompare && (
                <nav aria-label="Run views" className="runs-view-switch">
                  <Link to="/dashboard/runs" search={{ run: selected.id }} activeOptions={{ exact: true }}
                    aria-current={!showCompare && !showCompareRuns ? 'page' : undefined} className={viewLinkClass}>Recap</Link>
                  <Link to="/dashboard/runs" search={{ run: selected.id, view: 'compare' }} activeOptions={{ exact: true }}
                    aria-current={showCompare ? 'page' : undefined} className={viewLinkClass}>Compare teammate logs</Link>
                  <Link to="/dashboard/runs" search={{ run: selected.id, view: 'compare-runs', against: comparisonId }} activeOptions={{ exact: true }}
                    aria-current={showCompareRuns ? 'page' : undefined} className={viewLinkClass}>Compare runs</Link>
                </nav>
              )}
              {showCompare && userId ? (
                <RunComparison key={selected.id} run={selected} userId={userId} members={members} />
              ) : showCompareRuns ? (
                <RunPerformanceComparison key={selected.id} run={selected} history={history} comparisonId={comparisonId}
                  onSelect={against => void navigate({ search: { run: selected.id, view: 'compare-runs', against }, replace: true })} />
              ) : selected.review_summary ? (
                <div className="space-y-4" key={selected.id}>
                  <RunRecap summary={selected.review_summary} window={selected.finished_at
                    ? { started_at: selected.started_at, finished_at: selected.finished_at }
                    : undefined} />
                  {hasSelection && canCompare && <>
                    <RunDetailsPanel run={selected} />
                    <RunSharedSetupPanel run={selected} />
                    <RunLootEstimate run={selected} canOrganize={canOrganize} userId={userId} />
                  </>}
                </div>
              ) : <p className="text-sm text-default-600">This run has no map summary.</p>}
            </article>
          )}
        </div>
      )}
    </section>
  )
}

function PartyRunWorkspace({ groupId, selectedId, compare, compareRuns, comparisonId }: RunView & { groupId: string }) {
  const { data: user } = useCurrentUser()
  const { group, role, capabilities } = useActiveGroupContext(groupId)
  const canImportLogs = !!capabilities?.supportsPartyRunLogImport
  const roster = useGroupMembers(groupId)
  const members = roster.data
  const sessions = usePartyRuns(groupId)
  const action = usePartyRunAction(groupId)
  const navigate = useNavigate({ from: '/dashboard/runs' })
  const [composer, setComposer] = useState<'import' | 'timed'>()
  const [savedId, setSavedId] = useState<string>()
  const startId = useRef<string>(undefined)
  const importAttempt = useRef<{ id: string; summary: PartyRunLogReview }>(undefined)
  const [discardRunId, setDiscardRunId] = useState<string>()
  const composerHeading = useRef<HTMLHeadingElement>(null)
  const composerTrigger = useRef<HTMLButtonElement>(null)
  const timedTrigger = useRef<HTMLButtonElement>(null)
  const currentHeading = useRef<HTMLHeadingElement>(null)
  const canOrganize = role === 'admin' || role === 'editor'
  const current = sessions.data?.find(session => session.status === 'active' || session.status === 'review')
  const history = sessions.data?.filter(session => session.status === 'completed') ?? []
  const selectedInHistory = !!selectedId && history.some(run => run.id === selectedId)
  const lookupId = sessions.isSuccess && !selectedInHistory ? selectedId : undefined
  const lookup = usePartyRunSession(groupId, lookupId)
  const selectedLookup = lookupId ? lookup : undefined
  const recorder = !!user && current?.recorder_id === user.id
  const recorderMember = members?.find(member => member.user.id === current?.recorder_id)?.user
  const canLeadRun = recorder || canOrganize
  const canCompose = !!user && canOrganize && !current
  const showComposer = canCompose && !!composer
  const inRecap = !showComposer && (selectedInHistory || !!selectedLookup?.data)
  const isMobileDetail = showComposer || inRecap
  const showCurrent = !!current && !inRecap
  const composerTitle = composer === 'timed' ? 'Start a timed run' : 'Import a party run'
  const errorMessage = action.isError ? action.error?.message || 'The run could not be updated. Try again.' : undefined

  useEffect(() => {
    if (showComposer) composerHeading.current?.focus()
  }, [showComposer, composer])

  function navigateToRun(search: RunSelection) {
    void navigate({ search })
  }

  function showSavedRun(id: string) {
    setComposer(undefined)
    setSavedId(id)
    navigateToRun({ run: id })
  }

  function openComposer(mode: 'import' | 'timed') {
    action.reset()
    setComposer(mode)
  }

  function closeComposer() {
    const trigger = composer === 'timed' ? timedTrigger : composerTrigger
    setComposer(undefined)
    requestAnimationFrame(() => trigger.current?.focus())
  }

  function focusCurrentRun() {
    requestAnimationFrame(() => currentHeading.current?.focus())
  }

  function saveReview(id: string, summary: PartyRunReview) {
    action.mutate({ kind: 'save', id, summary }, { onSuccess: () => showSavedRun(id) })
  }

  return (
    <DashboardPage className="@container">
      {isMobileDetail && <h1 className="sr-only @min-[48rem]:hidden">Party runs</h1>}
      <DashboardPageHeader title="Party runs" className={isMobileDetail ? 'hidden @min-[48rem]:flex' : undefined}
        description={canImportLogs ? 'Review mapping sessions and compare teammate logs.' : 'Time mapping sessions and save recaps for your party.'}
        actions={canCompose && !showComposer && sessions.isSuccess && (
          <>
            {canImportLogs && <button type="button" ref={composerTrigger} className="button button--primary min-h-11"
              onClick={() => openComposer('import')}><FileUp size={16} aria-hidden="true" /> Import log</button>}
            <button type="button" ref={timedTrigger} className={cn('button min-h-11', canImportLogs ? 'button--secondary' : 'button--primary')}
              onClick={() => openComposer('timed')}><Clock3 size={16} aria-hidden="true" /> Start timed run</button>
          </>
        )} />
      {sessions.isPending && <div role="status" aria-busy="true" className="space-y-3">
        <p className="sr-only">Loading runs…</p>
        <div className="h-20 rounded-xl border border-divider bg-content1 motion-safe:animate-pulse" aria-hidden="true" />
        <div className="h-20 rounded-xl border border-divider bg-content1 motion-safe:animate-pulse" aria-hidden="true" />
      </div>}
      {sessions.isError && <div role="alert">
        <DashboardNotice title="Runs could not be loaded">
          <button type="button" className="button button--ghost min-h-11" onClick={() => void sessions.refetch()}>Try again</button>
        </DashboardNotice>
      </div>}
      {sessions.isSuccess && showComposer && user && (
        <section className="feature-panel min-w-0 max-w-5xl space-y-5 p-4 sm:p-5" aria-labelledby="run-composer-heading">
          <header className="flex flex-wrap items-start justify-between gap-2">
            <h2 id="run-composer-heading" ref={composerHeading} tabIndex={-1} className="text-xl font-semibold">{composerTitle}</h2>
            <button type="button" className="button button--ghost min-h-11" disabled={action.isPending}
              onClick={closeComposer}>Cancel {composer === 'timed' ? 'setup' : 'import'}</button>
          </header>
          {composer === 'import' && canImportLogs ? <RunLogReview mode="import" ownerId={user.id} busy={action.isPending} saveError={errorMessage}
            onSave={(summary, window) => {
              if (summary.source !== 'client_log' || !window) return
              const attempt = importAttempt.current
              const id = attempt?.summary === summary ? attempt.id : crypto.randomUUID()
              importAttempt.current = { id, summary }
              action.mutate({ kind: 'import', id, window, summary }, {
                onSuccess: saved => {
                  importAttempt.current = undefined
                  showSavedRun(saved?.id ?? id)
                },
              })
            }} /> : (
            <>
              <p className="max-w-prose text-sm text-default-600">
                Start before entering the first map. {group?.current_strategy_id ? 'The timed run uses your active strategy. ' : ''}
                {canImportLogs ? 'Afterward, review the recorder’s log or enter a manual recap.' : 'Afterward, enter the party’s map count and time in maps.'}
              </p>
              {members ? <StartPartyRun userId={user.id} members={members} busy={action.isPending}
                onStart={(recorderId, participants) => {
                  const id = startId.current ?? crypto.randomUUID()
                  startId.current = id
                  action.mutate({ kind: 'start', id, recorderId, participants }, {
                    onSuccess: () => {
                      startId.current = undefined
                      setComposer(undefined)
                      navigateToRun({})
                      focusCurrentRun()
                    },
                  })
                }} /> : roster.isError ? (
                <div role="alert" className="text-sm">Couldn’t load party members.{' '}
                  <button type="button" className="text-brand-readable underline" onClick={() => void roster.refetch()}>Try again</button>
                </div>
              ) : <p role="status" className="text-sm text-default-600">Loading party members…</p>}
              {errorMessage && <p role="alert" className="text-sm text-danger">{errorMessage}</p>}
            </>
          )}
        </section>
      )}
      {sessions.isSuccess && current && showCurrent && (
        <section className="feature-panel min-w-0 space-y-4 p-4 sm:p-5" aria-labelledby="current-run-heading">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id="current-run-heading" ref={currentHeading} tabIndex={-1} className="text-xl font-semibold">
                {current.status === 'active' ? 'Run in progress' : 'Run ready to review'}
              </h2>
              <p className="mt-1 text-sm text-default-600">
                <RunPeriod run={current} />{' · '}{current.participant_ids.length}
                {' '}{current.participant_ids.length === 1 ? 'player' : 'players'}
                {recorderMember ? ` · Recorder: ${recorderMember.display_name ?? recorderMember.poe_account_name}` : ''}
              </p>
              {current.strategy_context?.name && <p className="mt-1 text-sm text-default-600 wrap-anywhere">{current.strategy_context.name}</p>}
            </div>
            {canLeadRun && current.status === 'active' && <button type="button" className="button button--primary min-h-11"
              disabled={action.isPending}
              onClick={() => action.mutate({ kind: 'finish', id: current.id }, { onSuccess: focusCurrentRun })}>
              {action.isPending && action.variables?.kind === 'finish' ? 'Finishing…' : 'Finish run'}
            </button>}
          </div>
          {current.status === 'active' && canLeadRun && canImportLogs && (
            <p className="text-sm text-default-600">Have the recorder leave the last map before finishing the run.</p>
          )}
          {current.status === 'review' && (
            !recorder || !current.finished_at ? (
              <p className="text-sm text-default-600">Waiting for the recorder to save the run recap.</p>
            ) : canImportLogs ? (
              <RunLogReview key={current.id} mode="timed" ownerId={current.recorder_id} run={current} busy={action.isPending}
                saveError={action.variables?.kind === 'save' ? errorMessage : undefined}
                onSave={summary => saveReview(current.id, summary)} />
            ) : (
              <RunManualReview key={current.id} busy={action.isPending}
                saveError={action.variables?.kind === 'save' ? errorMessage : undefined}
                onSave={summary => saveReview(current.id, summary)} />
            )
          )}
          {canLeadRun && (
            <div className="flex flex-wrap items-center gap-2">
              {discardRunId === current.id ? (
                <>
                  <span className="text-sm text-default-600">Discard this run and its unsaved recap?</span>
                  <button type="button" className="button button--danger min-h-11" disabled={action.isPending}
                    onClick={() => action.mutate({ kind: 'discard', id: current.id }, {
                      onSuccess: () => {
                        setDiscardRunId(undefined)
                        requestAnimationFrame(() => (canImportLogs ? composerTrigger : timedTrigger).current?.focus())
                      },
                    })}>Confirm discard</button>
                  <button type="button" className="button button--ghost min-h-11" disabled={action.isPending}
                    onClick={() => setDiscardRunId(undefined)}>Keep run</button>
                </>
              ) : <button type="button" className="button button--ghost min-h-11" disabled={action.isPending}
                onClick={() => setDiscardRunId(current.id)}>Discard run</button>}
            </div>
          )}
          {errorMessage && action.variables?.kind !== 'save' && <p role="alert" className="text-sm text-danger">{errorMessage}</p>}
        </section>
      )}
      {sessions.isSuccess && !showComposer && (
        <>
          {!current && !history.length && !canOrganize && <p className="text-sm text-default-600">
            An admin or editor can record a run.{canImportLogs && ' You can add your log to a saved recap.'}
          </p>}
          <RunHistory history={history} selectedId={selectedId} compare={compare} compareRuns={compareRuns} comparisonId={comparisonId}
            savedId={savedId} members={members} userId={user?.id} canOrganize={canOrganize} lookup={selectedLookup} />
          {!!user && canImportLogs && <div hidden={inRecap}>
            <WeeklyMapsPanel groupId={groupId} isAdmin={role === 'admin'}
              runNames={new Map(history.map(run => [run.id, runTitle(run)]))} />
          </div>}
        </>
      )}
    </DashboardPage>
  )
}

export function PartyRunsPage(view: RunView) {
  const { groupId, capabilities } = useActiveGroupContext()

  if (capabilities?.supportsPartyRuns && groupId) {
    return <PartyRunWorkspace key={groupId} groupId={groupId} {...view} />
  }

  return (
    <DashboardPage>
      <DashboardPageHeader title="Party runs" />
      {capabilities?.supportsPartyRuns === false && (
        <DashboardNotice>Run recording is unavailable for this workspace.</DashboardNotice>
      )}
    </DashboardPage>
  )
}
