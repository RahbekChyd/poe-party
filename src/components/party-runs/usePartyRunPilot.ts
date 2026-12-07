import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { supabase } from '../../lib/supabase'

export interface PartyRunWeekly {
  week_start: string
  opted_in: boolean
  maps: number
  sessions: number
  pending_session_ids: string[]
  shared_this_week: boolean
  shared_previous_week: boolean
}

export interface PartyRunClassification {
  session_id: string
  map_tier: number
  activity: string
  party_size: number
}

export interface PartyRunPilot {
  map_tier: number | null
  activity: string | null
  party_size: number | null
  score_status: 'none' | 'pending' | 'confirmed' | 'withdrawn'
  map_count: number | null
  candidate_maps: number | null
  confirmed_by: string | null
  revision: string | null
  opted_in: boolean
  can_classify: boolean
  can_submit: boolean
  can_confirm: boolean
  can_withdraw: boolean
}

export interface PartyRunLootCapture {
  id: string
  started_at: string
  completed_at: string
  pricing_source: string
  pricing_market: string
  pricing_version: string
  tabs: { id: string; name: string }[]
}

export interface PartyRunLootCaptures {
  before: PartyRunLootCapture[]
  after: PartyRunLootCapture[]
}

export interface PartyRunValuation {
  owner_id: string
  before_id: string | null
  after_id: string | null
  tab_ids: string[]
  before_chaos: number
  after_chaos: number
  costs_chaos: number
  net_chaos: number
  chaos_per_map: number
  chaos_per_hour: number
  pricing_source: string
  pricing_market: string
  pricing_version: string
}

function usePilotRead<T>(
  groupId: string,
  key: readonly (string | undefined)[],
  rpc: string,
  args: Record<string, unknown>,
  enabled = true,
) {
  const { data: user } = useCurrentUser()
  return useQuery({
    queryKey: ['party-runs', user?.id, groupId, 'pilot', ...key],
    enabled: !!user && !!groupId && enabled,
    staleTime: 15_000,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc(rpc, args).abortSignal(signal)
      if (error) throw error
      return data as T
    },
  })
}

export function usePartyRunWeekly(groupId: string, weekStart?: string) {
  return usePilotRead<PartyRunWeekly>(groupId, ['weekly', weekStart], 'get_party_run_weekly', {
    p_group_id: groupId,
    ...(weekStart ? { p_week_start: weekStart } : {}),
  })
}

export function usePartyRunPilot(groupId: string, runId?: string) {
  return usePilotRead<PartyRunPilot>(groupId, ['run', runId], 'get_party_run_pilot',
    { p_session_id: runId }, !!runId)
}

export function usePartyRunClassifications(groupId: string, enabled: boolean) {
  return usePilotRead<PartyRunClassification[]>(groupId, ['classifications'], 'list_party_run_classifications',
    { p_group_id: groupId }, enabled)
}

export function usePartyRunLootCaptures(groupId: string, runId: string | undefined, enabled: boolean) {
  return usePilotRead<PartyRunLootCaptures>(groupId, ['captures', runId], 'list_party_run_loot_captures',
    { p_session_id: runId }, !!runId && enabled)
}

export function usePartyRunValuation(groupId: string, runId?: string) {
  return usePilotRead<PartyRunValuation | null>(groupId, ['valuation', runId], 'get_party_run_valuation',
    { p_session_id: runId }, !!runId)
}

type PilotAction =
  | { kind: 'opt-in'; enabled: boolean }
  | { kind: 'classify'; id: string; mapTier: number; activity: string; partySize: number }
  | { kind: 'submit'; id: string; mapCount: number }
  | { kind: 'confirm'; id: string; mapCount: number; revision: string }
  | { kind: 'withdraw'; id: string }
  | { kind: 'estimate'; id: string; beforeId: string; afterId: string; tabIds: string[]; costsChaos: number }

export function usePartyRunPilotAction(groupId: string) {
  const { data: user } = useCurrentUser()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (action: PilotAction) => {
      if (action.kind === 'opt-in') {
        const { error } = await supabase.rpc('set_party_run_weekly_opt_in', {
          p_group_id: groupId, p_enabled: action.enabled,
        })
        if (error) throw error
        return
      }

      const requests = {
        classify: 'save_party_run_classification',
        submit: 'submit_party_run_score',
        confirm: 'confirm_party_run_score',
        withdraw: 'withdraw_party_run_score',
        estimate: 'save_party_run_valuation',
      } as const
      const args: Record<string, unknown> = { p_session_id: action.id }
      if (action.kind === 'classify') Object.assign(args, {
        p_map_tier: action.mapTier, p_activity: action.activity, p_party_size: action.partySize,
      })
      if (action.kind === 'submit' || action.kind === 'confirm') args.p_map_count = action.mapCount
      if (action.kind === 'confirm') args.p_revision = action.revision
      if (action.kind === 'estimate') Object.assign(args, {
        p_before_id: action.beforeId, p_after_id: action.afterId,
        p_tab_ids: action.tabIds, p_costs_chaos: action.costsChaos,
      })
      const { error } = await supabase.rpc(requests[action.kind], args)
      if (error) throw error
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['party-runs', user?.id, groupId] }),
  })
}
