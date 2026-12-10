import { useId, useRef, useState } from 'react'
import { getPartyRunInsights } from '../../lib/party-run-comparison'
import { formatRunDuration } from './run-display'
import { RunPilotError, runPilotControl, runPilotPanel } from './RunPilotPanels'
import { usePartyRunPilot, usePartyRunPilotAction, usePartyRunClassifications, usePartyRunValuation, type PartyRunValuation } from './usePartyRunPilot'
import type { PartyRunSession } from './usePartyRuns'

const rate = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 })
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

type RunClassification = { map_tier: number; activity: string; party_size: number }
type RunProfile = NonNullable<ReturnType<typeof usePartyRunPilot>['data']>

function classified(profile?: RunProfile): profile is RunProfile & RunClassification {
  return profile?.map_tier != null && !!profile.activity && profile.party_size != null
}

function profileLabel(profile: RunClassification) {
  return `Tier ${profile.map_tier} · ${profile.activity} · ${profile.party_size} ${profile.party_size === 1 ? 'player' : 'players'}`
}

function RunDetailsForm({ run, profile, close }: { run: PartyRunSession; profile: RunProfile; close: () => void }) {
  const [tier, setTier] = useState(String(profile.map_tier ?? ''))
  const [activity, setActivity] = useState(profile.activity ?? '')
  const [partySize, setPartySize] = useState(String(profile.party_size ?? ''))
  const action = usePartyRunPilotAction(run.group_id)
  const ready = !!tier && !!activity.trim() && !!partySize

  return <form className="space-y-3" onSubmit={event => {
    event.preventDefault()
    if (!ready || action.isPending) return
    action.mutate({ kind: 'classify', id: run.id, mapTier: Number(tier), activity: activity.trim(), partySize: Number(partySize) }, { onSuccess: close })
  }}>
    <div className="grid gap-3 sm:grid-cols-[minmax(5rem,1fr)_minmax(8rem,2fr)_minmax(6rem,1fr)]">
      <label className="grid gap-1 text-sm font-medium">Map tier
        <input type="number" min="1" max="17" step="1" inputMode="numeric" required className={runPilotControl}
          value={tier} onChange={event => setTier(event.target.value)} disabled={action.isPending} />
      </label>
      <label className="grid gap-1 text-sm font-medium">Activity
        <input type="text" placeholder="e.g. Strongboxes" required maxLength={80} className={runPilotControl}
          value={activity} onChange={event => setActivity(event.target.value)} disabled={action.isPending} />
      </label>
      <label className="grid gap-1 text-sm font-medium">Party size
        <input type="number" min="1" max="6" step="1" inputMode="numeric" required className={runPilotControl}
          value={partySize} onChange={event => setPartySize(event.target.value)} disabled={action.isPending} />
      </label>
    </div>
    {action.isError && <RunPilotError message={action.error.message || 'Run details could not be saved.'} />}
    <div className="flex flex-wrap gap-2">
      <button type="submit" className="button button--primary min-h-11" disabled={!ready || action.isPending}>
        {action.isPending ? 'Saving…' : 'Save run details'}
      </button>
      <button type="button" className="button button--ghost min-h-11" disabled={action.isPending} onClick={close}>Cancel</button>
    </div>
  </form>
}

export function RunDetailsPanel({ run }: { run: PartyRunSession }) {
  const heading = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const [editing, setEditing] = useState(false)
  const query = usePartyRunPilot(run.group_id, run.id)
  const profile = query.data

  function close() {
    setEditing(false)
    requestAnimationFrame(() => trigger.current?.focus())
  }

  return <section className={runPilotPanel} aria-labelledby={heading}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h4 id={heading} ref={headingRef} tabIndex={-1} className="font-semibold">Run details</h4>
        {!editing && profile && <p className="mt-1 text-sm text-default-600 wrap-anywhere">
          {classified(profile) ? profileLabel(profile) : 'Add tier, activity, and party size to compare runs.'}
        </p>}
      </div>
      {!editing && profile?.can_classify && <button type="button" ref={trigger} className="button button--secondary min-h-11"
        onClick={() => { setEditing(true); headingRef.current?.focus() }}>{classified(profile) ? 'Edit run details' : 'Add run details'}</button>}
    </div>
    {query.isPending && <p role="status" className="text-sm text-default-600">Loading run details…</p>}
    {query.isError && <RunPilotError message="Run details could not be loaded." retry={() => void query.refetch()} />}
    {editing && profile?.can_classify && <RunDetailsForm key={run.id} run={run} profile={profile} close={close} />}
  </section>
}

function measuredRun(run: PartyRunSession) {
  if (run.review_summary?.source !== 'client_log' || !run.review_summary.maps.length || !run.finished_at) return null
  const insight = getPartyRunInsights(run.review_summary, { started_at: run.started_at, finished_at: run.finished_at })
  if (insight.elapsed <= 0) return null
  return { ...insight, mapsPerHour: insight.maps.length * 3_600_000 / insight.elapsed }
}

function hasTiming(run: PartyRunSession) {
  return run.review_summary?.source === 'client_log' && run.review_summary.maps.length > 0 &&
    !!run.finished_at && Date.parse(run.finished_at) > Date.parse(run.started_at)
}

function performanceTitle(run: PartyRunSession) {
  return `${run.strategy_context?.name ?? 'Party mapping'} · ${date.format(new Date(run.started_at))}`
}

function comparableValuation(a?: PartyRunValuation | null, b?: PartyRunValuation | null) {
  return !!a && !!b && a.owner_id === b.owner_id && a.pricing_source === b.pricing_source &&
    a.pricing_market === b.pricing_market && a.pricing_version === b.pricing_version &&
    a.tab_ids.length === b.tab_ids.length && a.tab_ids.every(id => b.tab_ids.includes(id))
}

function PerformanceCard({ run, label, estimate }: { run: PartyRunSession; label: string; estimate?: PartyRunValuation | null }) {
  const stats = measuredRun(run)
  if (!stats) return null
  return <section aria-label={label} className="min-w-0 space-y-3 rounded-lg border border-divider bg-surface p-3 sm:row-span-2 sm:grid sm:grid-rows-subgrid sm:space-y-0 sm:p-4">
    <header>
      <h5 className="text-sm font-semibold">{label}</h5>
      <p className="mt-1 text-sm font-medium wrap-anywhere">{run.strategy_context?.name ?? 'Party mapping'}</p>
      <time dateTime={run.started_at} className="text-sm text-default-600">{date.format(new Date(run.started_at))}</time>
    </header>
    <dl className="grid gap-2 text-sm tabular-nums">
      <div className="flex flex-wrap justify-between gap-x-3"><dt>Median time per map</dt><dd className="font-semibold">{formatRunDuration(stats.median)}</dd></div>
      <div className="flex flex-wrap justify-between gap-x-3"><dt>Maps per hour</dt><dd className="font-semibold">{rate.format(stats.mapsPerHour)}</dd></div>
      <div className="flex flex-wrap justify-between gap-x-3 text-default-600"><dt>Run window</dt><dd>{formatRunDuration(stats.elapsed)}</dd></div>
      <div className="flex flex-wrap justify-between gap-x-3 text-default-600"><dt>Observed maps</dt><dd>{stats.maps.length}</dd></div>
      {estimate && <>
        <div className="flex flex-wrap justify-between gap-x-3"><dt>Estimated chaos per map</dt><dd className="font-semibold">{rate.format(estimate.chaos_per_map)}</dd></div>
        <div className="flex flex-wrap justify-between gap-x-3"><dt>Estimated chaos per hour</dt><dd className="font-semibold">{rate.format(estimate.chaos_per_hour)}</dd></div>
      </>}
    </dl>
  </section>
}

export function RunPerformanceComparison({ run, history, comparisonId, onSelect }: {
  run: PartyRunSession
  history: PartyRunSession[]
  comparisonId?: string
  onSelect: (id: string | undefined) => void
}) {
  const heading = useId()
  const profileQuery = usePartyRunPilot(run.group_id, run.id)
  const profile = profileQuery.data
  const comparable = classified(profile)
  const profiles = usePartyRunClassifications(run.group_id, comparable)
  const candidates = new Set((profiles.data ?? []).filter(option => comparable && option.map_tier === profile.map_tier &&
    option.activity.trim().toLowerCase() === profile.activity.trim().toLowerCase() && option.party_size === profile.party_size
  ).map(option => option.session_id))
  const choices = history.filter(candidate => candidate.id !== run.id && candidate.league === run.league &&
    candidates.has(candidate.id) && hasTiming(candidate))
  const selected = choices.find(candidate => candidate.id === comparisonId)
  const baselineEstimate = usePartyRunValuation(run.group_id, selected ? run.id : undefined)
  const comparisonEstimate = usePartyRunValuation(run.group_id, selected?.id)
  const compareCurrency = comparableValuation(baselineEstimate.data, comparisonEstimate.data)

  return <div className="space-y-4">
    {!comparable && <RunDetailsPanel run={run} />}
    {comparable && <section className={runPilotPanel} aria-labelledby={heading}>
      <header>
        <h4 id={heading} className="text-lg font-semibold">Compare runs</h4>
        <p className="mt-1 text-sm text-default-600 wrap-anywhere">{profileLabel(profile)}</p>
      </header>
      {profiles.isPending && <p role="status" className="text-sm text-default-600">Finding comparable runs…</p>}
      {profiles.isError && <RunPilotError message="Comparable runs could not be loaded." retry={() => void profiles.refetch()} />}
      {profiles.isSuccess && (!choices.length ? <p className="text-sm text-default-600">
        No other saved log runs have the same tier, activity, and party size.
      </p> : <label className="grid max-w-lg gap-1 text-sm font-medium">Choose a comparable run
        <select className={runPilotControl} value={selected?.id ?? ''} onChange={event => onSelect(event.target.value || undefined)}>
          <option value="">Select a saved run</option>
          {choices.map(option => <option key={option.id} value={option.id}>{performanceTitle(option)}</option>)}
        </select>
      </label>)}
      {profiles.isSuccess && comparisonId && !selected && <p role="status" className="text-sm text-default-600">That recap is no longer available for comparison.</p>}
      {selected && <div className="grid gap-3 sm:grid-cols-2" role="group" aria-label="Run performance results">
        <PerformanceCard run={run} label="Selected run" estimate={compareCurrency ? baselineEstimate.data : null} />
        <PerformanceCard run={selected} label="Comparison run" estimate={compareCurrency ? comparisonEstimate.data : null} />
      </div>}
      {selected && <p className="text-sm text-default-600">Median time uses observed visits, including returns. Maps per hour uses the full run window.</p>}
    </section>}
  </div>
}
