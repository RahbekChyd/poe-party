import { useDeferredValue, useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { supabase } from '../../lib/supabase'
import type { SharedStrategyVersion } from '../strategies/SharedStrategyVersions'
import { RunPilotError, runPilotControl, runPilotPanel } from './RunPilotPanels'
import type { PartyRunSession } from './usePartyRuns'

interface RunSharedSetup {
  can_attach: boolean
  can_detach: boolean
  assigned: boolean
  setup: SharedStrategyVersion | null
}

const publishedDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

function sharedVersionDate(value: string) {
  return publishedDate.format(new Date(value))
}

export function RunSharedSetupPanel({ run }: { run: PartyRunSession }) {
  const heading = useId()
  const { data: user } = useCurrentUser()
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const deferredSearch = useDeferredValue(search.trim())
  const key = ['party-run-shared-setup', user?.id, run.group_id, run.id] as const
  const setup = useQuery({
    queryKey: key,
    enabled: !!user,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc('get_party_run_shared_setup', {
        p_session_id: run.id,
      }).abortSignal(signal)
      if (error) throw error
      return data as RunSharedSetup | null
    },
  })
  const choices = useQuery({
    queryKey: [...key, 'versions', deferredSearch],
    enabled: editing && !!setup.data?.can_attach,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc('list_party_run_setup_versions', {
        p_session_id: run.id, p_search: deferredSearch,
      }).abortSignal(signal)
      if (error) throw error
      return (Array.isArray(data) ? data : []) as SharedStrategyVersion[]
    },
  })
  const save = useMutation({
    mutationFn: async (versionId: string | null) => {
      const { error } = await supabase.rpc('set_party_run_shared_setup', {
        p_session_id: run.id, p_version_id: versionId,
      })
      if (error) throw error
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: key }),
        queryClient.invalidateQueries({ queryKey: ['public-party-strategy-popularity'] }),
      ])
      setEditing(false)
    },
  })
  const current = setup.data
  const linkedVersion = current?.setup
  const pickedVersion = choices.data?.find(item => item.id === selectedId)
  if (!current || (!current.assigned && !current.can_attach)) return null

  return (
    <section className={runPilotPanel} aria-labelledby={heading}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={heading} className="text-lg font-semibold">Shared setup</h2>
          {linkedVersion ? (
            <p className="mt-1 text-sm text-default-600 wrap-anywhere">
              {linkedVersion.name} · Version {linkedVersion.version} · {sharedVersionDate(linkedVersion.published_at)}
            </p>
          ) : <p className="mt-1 text-sm text-default-600">
            {current.assigned ? 'This version is no longer shared.' : 'Link the public version your party played.'}
          </p>}
        </div>
        {!editing && current.can_attach && (
          <button type="button" className="button button--secondary min-h-11" disabled={save.isPending}
            onClick={() => { save.reset(); setSearch(''); setSelectedId(''); setEditing(true) }}>
            {current.assigned ? 'Change setup version' : 'Link setup version'}
          </button>
        )}
      </header>
      {editing && (
        <form className="space-y-3" onSubmit={event => {
          event.preventDefault()
          if (selectedId) save.mutate(selectedId)
        }}>
          <p className="text-sm text-default-600">Linking allows this run to count toward public setup usage totals.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-medium">
              Find a setup
              <input type="search" autoComplete="off" maxLength={100} className={runPilotControl} value={search}
                onChange={event => { setSearch(event.currentTarget.value); setSelectedId('') }} />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Setup version
              <select className={runPilotControl} value={selectedId} onChange={event => setSelectedId(event.currentTarget.value)}
                disabled={!choices.data?.length || save.isPending}>
                <option value="">Select a version</option>
                {choices.data?.map(item => (
                  <option key={item.id} value={item.id}>v{item.version} · {sharedVersionDate(item.published_at)} · {item.name}</option>
                ))}
              </select>
            </label>
          </div>
          {pickedVersion && <p className="text-sm text-default-600 wrap-anywhere">
            {pickedVersion.name} · Version {pickedVersion.version} · {sharedVersionDate(pickedVersion.published_at)}
          </p>}
          {choices.isPending && <p role="status" className="text-sm text-default-600">Finding shared setup versions…</p>}
          {choices.data?.length === 0 && <p role="status" className="text-sm text-default-600">No matching versions were published before this run.</p>}
          {choices.isError && <RunPilotError message="Setup versions could not be loaded." retry={() => void choices.refetch()} />}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="button button--primary min-h-11" disabled={!selectedId || save.isPending}>Share setup use</button>
            <button type="button" className="button button--ghost min-h-11" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      )}
      {!editing && current.can_detach && (
        <button type="button" className="button button--ghost min-h-11" disabled={save.isPending}
          onClick={() => save.mutate(null)}>Withdraw setup use</button>
      )}
      {save.isError && <RunPilotError message={save.error.message} />}
      {save.isSuccess && <p role="status" className="text-sm text-success">{save.variables ? 'Setup version linked.' : 'Setup use withdrawn.'}</p>}
    </section>
  )
}
