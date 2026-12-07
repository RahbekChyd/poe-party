import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import type { MapRequirements } from '../../hooks/useStrategies'
import { supabase } from '../../lib/supabase'
import { normalizeScarabs } from '../../lib/strategy-scarabs'
import { normalizeThreads } from '../../lib/strategy-threads'
import { usePartyFinderLeagueDirectory } from '../party-finder/usePartyFinder'
import { StrategyInfoSection } from './StrategyInfoSection'

export interface SharedStrategyVersion {
  id: string
  name: string
  version: number
  published_at: string
}

interface VersionPopularity {
  version: number
  published_at: string
  parties: number
  runs: number
}

interface PublishedSetup {
  description: string | null
  atlas_tree_url: string | null
  scarabs: unknown
  threads: unknown
  map_trade_link: string | null
  map_requirements: MapRequirements | null
  map_cost: number | null
}

const publicPopularityKey = ['public-party-strategy-popularity'] as const
const publicVersionKey = ['public-party-strategy-versions'] as const
const publishedDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const emptyMarket = new Map()

function sharedVersionDate(value: string) {
  return publishedDate.format(new Date(value))
}

export function SharedStrategyPublisher({ strategyId, groupId, league }: {
  strategyId: string
  groupId: string
  league: string
}) {
  const heading = useId()
  const { data: user } = useCurrentUser()
  const queryClient = useQueryClient()
  const directory = usePartyFinderLeagueDirectory(null)
  const isPublicLeague = directory.data?.leagues.some(item => item.id === league && !item.is_private)
  const key = ['party-strategy-versions', user?.id, groupId, strategyId] as const
  const versions = useQuery({
    queryKey: key,
    enabled: !!user && !!isPublicLeague,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc('list_party_strategy_setup_versions', {
        p_strategy_id: strategyId,
      }).abortSignal(signal)
      if (error) throw error
      return (Array.isArray(data) ? data : []) as SharedStrategyVersion[]
    },
  })
  const publish = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('publish_party_strategy_setup_version', { p_strategy_id: strategyId })
      if (error) throw error
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: key }),
        queryClient.invalidateQueries({ queryKey: [...publicVersionKey, strategyId] }),
      ])
    },
  })
  if (!isPublicLeague) return null

  return (
    <section aria-labelledby={heading} className="space-y-3 border-t border-divider pt-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={heading} className="text-lg font-semibold">Shared setup versions</h2>
          <p className="mt-1 text-sm text-default-600">Save a fixed version for parties to reference in future run recaps.</p>
        </div>
        <button type="button" className="button button--secondary min-h-11"
          disabled={publish.isPending} onClick={() => publish.mutate()}>
          {publish.isPending ? 'Publishing…' : 'Publish setup version'}
        </button>
      </header>
      {versions.isError && <p role="alert" className="text-sm text-danger">
        Setup versions could not be loaded.{' '}
        <button type="button" className="text-brand-readable underline" onClick={() => void versions.refetch()}>Try again</button>
      </p>}
      {!!versions.data?.length && <ul aria-label="Published setup versions" className="divide-y divide-divider text-sm">
        {versions.data.map(item => <li key={item.id} className="flex flex-wrap justify-between gap-2 py-2">
          <span className="font-medium">Version {item.version} · {item.name}</span>
          <time dateTime={item.published_at} className="text-default-600">{sharedVersionDate(item.published_at)}</time>
        </li>)}
      </ul>}
      {publish.isSuccess && <p role="status" className="text-sm text-success">The current setup version is ready to reference.</p>}
      {publish.isError && <p role="alert" className="text-sm text-danger">The setup version could not be published. Try again.</p>}
    </section>
  )
}

export function PublicStrategyPopularity({ strategyId }: { strategyId: string }) {
  const heading = useId()
  const popularity = useQuery({
    queryKey: [...publicPopularityKey, strategyId],
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc('get_party_strategy_popularity', {
        p_strategy_id: strategyId,
      }).abortSignal(signal)
      if (error) throw error
      return (Array.isArray(data) ? data : []) as VersionPopularity[]
    },
    retry: false,
  })
  if (!popularity.data?.length) return null
  return (
    <section aria-labelledby={heading} className="space-y-3 rounded-xl border border-divider bg-content1 p-4 sm:p-5">
      <h2 id={heading} className="text-lg font-semibold">Shared setup usage</h2>
      <ul className="divide-y divide-divider">
        {popularity.data.map(item => <li key={item.version} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-2">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-sm font-semibold">Version {item.version}</span>
            <time dateTime={item.published_at} className="text-sm text-default-600">{sharedVersionDate(item.published_at)}</time>
          </div>
          <span className="text-sm tabular-nums">{item.parties} parties · {item.runs} runs</span>
        </li>)}
      </ul>
    </section>
  )
}

export function PublicSharedStrategyVersions({ strategyId }: { strategyId: string }) {
  const heading = useId()
  const [picked, setPicked] = useState('')
  const versions = useQuery({
    queryKey: [...publicVersionKey, strategyId],
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc('list_public_party_strategy_setup_versions', {
        p_strategy_id: strategyId,
      }).abortSignal(signal)
      if (error) throw error
      return (Array.isArray(data) ? data : []) as SharedStrategyVersion[]
    },
    retry: false,
  })
  const selected = versions.data?.find(item => item.id === picked)
  const detail = useQuery({
    queryKey: [...publicVersionKey, strategyId, 'setup', selected?.id],
    enabled: !!selected,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc('get_public_party_strategy_setup_version', {
        p_version_id: selected?.id,
      }).abortSignal(signal)
      if (error) throw error
      return data as PublishedSetup | null
    },
    retry: false,
  })
  if (!versions.data?.length) return null

  const setup = detail.data
  return (
    <section aria-labelledby={heading} className="space-y-3 rounded-xl border border-divider bg-content1 p-4 sm:p-5">
      <h2 id={heading} className="text-lg font-semibold">Published setup versions</h2>
      <label className="grid max-w-lg gap-1 text-sm font-medium">
        View a setup version
        <select className="select__trigger min-h-11 w-full min-w-0" value={selected?.id ?? ''}
          onChange={event => setPicked(event.currentTarget.value)}>
          <option value="">Select a version</option>
          {versions.data.map(item => (
            <option key={item.id} value={item.id}>Version {item.version} · {item.name} · {sharedVersionDate(item.published_at)}</option>
          ))}
        </select>
      </label>
      {selected && detail.isPending && <p role="status" className="text-sm text-default-600">Loading setup version…</p>}
      {selected && (detail.isError || detail.data === null) && <p role="alert" className="text-sm text-danger">
        This setup version is unavailable.
      </p>}
      {setup && (
        <div className="min-w-0 space-y-3">
          {setup.description && <p className="whitespace-pre-wrap text-sm text-default-600 wrap-anywhere">{setup.description}</p>}
          {setup.map_cost != null && <p className="text-sm">Base map cost · {setup.map_cost}c</p>}
          <StrategyInfoSection
            atlasTreeUrl={setup.atlas_tree_url?.startsWith('https://') ? setup.atlas_tree_url : null}
            threads={normalizeThreads(setup.threads)}
            legacyScarabs={normalizeScarabs(setup.scarabs)}
            mapTradeLink={setup.map_trade_link?.startsWith('https://') ? setup.map_trade_link : null}
            mapRequirements={setup.map_requirements ?? {}}
            threadPriceMap={emptyMarket}
            threadIconMap={emptyMarket}
          />
        </div>
      )}
    </section>
  )
}
