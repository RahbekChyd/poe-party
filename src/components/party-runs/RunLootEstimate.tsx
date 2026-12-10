import { useId, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { RunPilotError, runPilotControl, runPilotPanel } from './RunPilotPanels'
import {
  usePartyRunLootCaptures,
  usePartyRunPilotAction,
  usePartyRunValuation,
  type PartyRunLootCapture,
  type PartyRunLootCaptures,
  type PartyRunValuation,
} from './usePartyRunPilot'
import type { PartyRunSession } from './usePartyRuns'

const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const chaos = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })

function commonTabs(before: PartyRunLootCapture, after: PartyRunLootCapture) {
  const afterIds = new Set(after.tabs.map(tab => tab.id))
  return before.tabs.filter(tab => afterIds.has(tab.id))
}

function samePricing(before: PartyRunLootCapture, after: PartyRunLootCapture) {
  return before.pricing_source === after.pricing_source && before.pricing_market === after.pricing_market &&
    before.pricing_version === after.pricing_version
}

function CaptureSelect({ label, captures, value, disabled, onChange }: {
  label: string
  captures: PartyRunLootCapture[]
  value: string
  disabled?: boolean
  onChange: (id: string) => void
}) {
  return <label className="grid min-w-0 gap-1 text-sm font-medium">
    {label}
    <select required disabled={disabled} className={runPilotControl} value={value} onChange={event => onChange(event.target.value)}>
      <option value="">Select a capture</option>
      {captures.map(capture => <option key={capture.id} value={capture.id}>{timestamp.format(new Date(capture.completed_at))}</option>)}
    </select>
  </label>
}

function LootEstimateForm({ run, captures, estimate, close, saved }: {
  run: PartyRunSession
  captures: PartyRunLootCaptures
  estimate?: PartyRunValuation | null
  close: () => void
  saved: () => void
}) {
  const [beforeId, setBeforeId] = useState(estimate?.before_id ?? '')
  const [afterId, setAfterId] = useState(estimate?.after_id ?? '')
  const [tabIds, setTabIds] = useState(estimate?.tab_ids ?? [])
  const [costs, setCosts] = useState(String(estimate?.costs_chaos ?? ''))
  const action = usePartyRunPilotAction(run.group_id)
  const before = captures.before.find(capture => capture.id === beforeId)
  const afterChoices = before ? captures.after.filter(capture => samePricing(before, capture) && commonTabs(before, capture).length > 0) : []
  const after = afterChoices.find(capture => capture.id === afterId)
  const tabs = before && after ? commonTabs(before, after) : []
  const selectedTabs = tabs.filter(tab => tabIds.includes(tab.id))
  const parsedCosts = Number(costs)
  const ready = !!before && !!after && selectedTabs.length > 0 && costs.trim() !== '' && Number.isFinite(parsedCosts) && parsedCosts >= 0

  function changeBefore(id: string) {
    setBeforeId(id)
    setAfterId('')
    setTabIds([])
  }

  function changeAfter(id: string) {
    setAfterId(id)
    setTabIds([])
  }

  return <form className="space-y-3" onSubmit={event => {
    event.preventDefault()
    if (!before || !after || !ready || action.isPending) return
    action.mutate({ kind: 'estimate', id: run.id, beforeId: before.id, afterId: after.id,
      tabIds: selectedTabs.map(tab => tab.id), costsChaos: parsedCosts }, { onSuccess: saved })
  }}>
    <p className="text-sm text-default-600">Use the same tabs for run loot in both captures. Enter costs paid outside those tabs.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <CaptureSelect label="Before the run" captures={captures.before} value={before?.id ?? ''} disabled={action.isPending} onChange={changeBefore} />
      <CaptureSelect label="After the run" captures={afterChoices} value={after?.id ?? ''} disabled={!before || action.isPending} onChange={changeAfter} />
    </div>
    {before && !afterChoices.length && <p role="status" className="text-sm text-default-600">No later capture has a shared loot tab and matching pricing.</p>}
    {tabs.length > 0 && <fieldset className="space-y-2" disabled={action.isPending}>
      <legend className="text-sm font-medium">Loot tabs</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {tabs.map(tab => <label key={tab.id} className="flex min-h-11 items-center gap-2 rounded-lg border border-control bg-surface px-3 py-2 text-sm">
          <input type="checkbox" checked={tabIds.includes(tab.id)} className="size-4 shrink-0 accent-primary" onChange={event => {
            setTabIds(current => event.target.checked ? [...current, tab.id] : current.filter(id => id !== tab.id))
          }} />
          <span className="min-w-0 wrap-anywhere">{tab.name}</span>
        </label>)}
      </div>
    </fieldset>}
    <label className="grid w-full max-w-48 gap-1 text-sm font-medium">Costs (chaos)
      <input type="number" min="0" step="0.0001" required inputMode="decimal" className={runPilotControl}
        value={costs} onChange={event => setCosts(event.target.value)} disabled={action.isPending} />
    </label>
    {action.isError && <RunPilotError message={action.error.message || 'The loot estimate could not be saved.'} />}
    <div className="flex flex-wrap gap-2">
      <button type="submit" className="button button--primary min-h-11" disabled={!ready || action.isPending}>
        {action.isPending ? 'Saving…' : 'Save estimate'}
      </button>
      <button type="button" className="button button--ghost min-h-11" disabled={action.isPending} onClick={close}>Cancel</button>
    </div>
  </form>
}

function LootEstimateResult({ estimate }: { estimate: PartyRunValuation }) {
  return <div className="space-y-3">
    <dl className="flex flex-wrap gap-x-6 gap-y-3">
      <div><dt className="text-sm text-default-600">Estimated net currency</dt><dd className="text-xl font-semibold tabular-nums">{chaos.format(estimate.net_chaos)}c</dd></div>
      <div><dt className="text-sm text-default-600">Chaos per map</dt><dd className="text-xl font-semibold tabular-nums">{chaos.format(estimate.chaos_per_map)}</dd></div>
      <div><dt className="text-sm text-default-600">Chaos per hour</dt><dd className="text-xl font-semibold tabular-nums">{chaos.format(estimate.chaos_per_hour)}</dd></div>
    </dl>
    <p className="text-sm text-default-600">
      {estimate.tab_ids.length} loot {estimate.tab_ids.length === 1 ? 'tab' : 'tabs'} · {chaos.format(estimate.costs_chaos)}c recorded costs · Stored prices
    </p>
    {(estimate.before_id || estimate.after_id) && <div className="flex flex-wrap gap-x-4 text-sm">
      {estimate.before_id && <Link to="/dashboard/economy/$userId" params={{ userId: estimate.owner_id }} search={{ historyId: estimate.before_id }}
        className="inline-flex min-h-11 items-center text-brand-readable hover:underline">Before capture</Link>}
      {estimate.after_id && <Link to="/dashboard/economy/$userId" params={{ userId: estimate.owner_id }} search={{ historyId: estimate.after_id }}
        className="inline-flex min-h-11 items-center text-brand-readable hover:underline">After capture</Link>}
    </div>}
  </div>
}

export function RunLootEstimate({ run, canOrganize, userId }: { run: PartyRunSession; canOrganize: boolean; userId?: string }) {
  const heading = useId()
  const draftHeading = useRef<HTMLHeadingElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState(false)
  const estimate = usePartyRunValuation(run.group_id, run.id)
  const canEdit = canOrganize && (!estimate.data || estimate.data.owner_id === userId)
  const captures = usePartyRunLootCaptures(run.group_id, run.id, editing && canEdit)

  function close() {
    setEditing(false)
    requestAnimationFrame(() => trigger.current?.focus())
  }

  return <section className={runPilotPanel} aria-labelledby={heading}>
    <header className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h4 id={heading} className="font-semibold">Estimated currency</h4>
        {!estimate.data && !editing && estimate.isSuccess && <p className="mt-1 text-sm text-default-600">Compare the value of loot tabs before and after the run.</p>}
      </div>
      {canEdit && !editing && estimate.isSuccess && <button type="button" ref={trigger} className="button button--secondary min-h-11" onClick={() => {
        setSaved(false)
        setEditing(true)
        requestAnimationFrame(() => draftHeading.current?.focus())
      }}>{estimate.data ? 'Edit loot estimate' : 'Link loot snapshots'}</button>}
    </header>
    {saved && <p role="status" className="text-sm text-success">Loot estimate saved.</p>}
    {estimate.isPending && <p role="status" className="text-sm text-default-600">Loading estimate…</p>}
    {estimate.isError && <RunPilotError message="The loot estimate could not be loaded." retry={() => void estimate.refetch()} />}
    {!editing && estimate.data && <LootEstimateResult estimate={estimate.data} />}
    {editing && canEdit && <div className="space-y-3 border-t border-divider pt-3">
      <h5 ref={draftHeading} tabIndex={-1} className="font-semibold">Link loot snapshots</h5>
      {captures.isPending && <p role="status" className="text-sm text-default-600">Loading eligible captures…</p>}
      {captures.isError && <RunPilotError message="Loot captures could not be loaded." retry={() => void captures.refetch()} />}
      {captures.data && (captures.data.before.length && captures.data.after.length
        ? <LootEstimateForm run={run} captures={captures.data} estimate={estimate.data} close={close} saved={() => { setSaved(true); close() }} />
        : <p className="text-sm text-default-600">{!captures.data.before.length ? 'No eligible capture before the run.' : 'No eligible capture after the run.'}
          {' '}<Link to="/dashboard/economy" className="text-brand-readable underline">Open Economy</Link></p>)}
      {(captures.isError || captures.isPending || !captures.data?.before.length || !captures.data.after.length) && (
        <button type="button" className="button button--ghost min-h-11" onClick={close}>Cancel</button>
      )}
    </div>}
  </section>
}
