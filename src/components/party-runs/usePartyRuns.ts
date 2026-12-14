import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import type { PoeGame } from '../../lib/poe-game'
import { supabase } from '../../lib/supabase'
import type { PartyRunLogReview, PartyRunLogWindow, PartyRunManualReview } from '../../lib/party-run-log'

export type PartyRunReview = PartyRunLogReview | PartyRunManualReview

export interface PartyRunSession {
  id: string
  group_id: string
  game: PoeGame
  league: string
  recorder_id: string
  participant_ids: string[]
  strategy_context: {
    id: string
    name: string
    atlas_tree_url?: string | null
    setup_cutoff_at: string
  } | null
  started_at: string
  finished_at: string | null
  status: 'active' | 'review' | 'completed' | 'discarded'
  review_summary: PartyRunReview | null
}

export interface PartyRunContribution {
  user_id: string
  summary: PartyRunLogReview
}

export function usePartyRuns(groupId: string) {
  const { data: user } = useCurrentUser()
  return useQuery({
    queryKey: ['party-runs', user?.id, groupId, 'sessions'],
    enabled: !!user,
    staleTime: 15_000,
    refetchInterval: 15_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('list_party_run_sessions', { p_group_id: groupId })
      if (error) throw error
      return data as PartyRunSession[]
    },
  })
}

export function usePartyRunSession(groupId: string, sessionId?: string) {
  const { data: user } = useCurrentUser()
  return useQuery({
    queryKey: ['party-runs', user?.id, groupId, 'session', sessionId],
    enabled: !!user && !!sessionId,
    staleTime: 15_000,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc('get_party_run_session', { p_session_id: sessionId })
        .abortSignal(signal)
      if (error) throw error
      const run = data as PartyRunSession | null
      return run?.group_id === groupId ? run : null
    },
  })
}

export function usePartyRunContributions(groupId: string, sessionId: string) {
  const { data: user } = useCurrentUser()
  return useQuery({
    queryKey: ['party-runs', user?.id, groupId, 'contributions', sessionId],
    enabled: !!user,
    staleTime: 15_000,
    refetchInterval: 15_000,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc('list_party_run_contributions', { p_session_id: sessionId })
        .abortSignal(signal)
      if (error) throw error
      return data as PartyRunContribution[]
    },
  })
}

type RunAction =
  | { kind: 'start'; id: string; recorderId: string; participants: string[] }
  | { kind: 'finish' | 'discard'; id: string }
  | { kind: 'save'; id: string; summary: PartyRunReview }
  | { kind: 'import'; id: string; window: PartyRunLogWindow; summary: PartyRunLogReview }
  | { kind: 'contribute'; id: string; summary: PartyRunLogReview }

export function usePartyRunAction(groupId: string) {
  const { data: user } = useCurrentUser()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (action: RunAction) => {
      const requests = {
        start: 'start_party_run_session',
        finish: 'finish_party_run_session',
        discard: 'discard_party_run_session',
        save: 'save_party_run_review',
        import: 'import_party_run_session',
        contribute: 'save_party_run_contribution',
      } as const
      const args: Record<string, unknown> = { p_session_id: action.id }
      if (action.kind === 'start') {
        Object.assign(args, {
          p_group_id: groupId,
          p_recorder_id: action.recorderId,
          p_participant_ids: action.participants,
        })
      }
      if (action.kind === 'import') {
        Object.assign(args, {
          p_group_id: groupId,
          p_started_at: action.window.started_at,
          p_finished_at: action.window.finished_at,
        })
      }
      if (action.kind === 'save' || action.kind === 'import' || action.kind === 'contribute') args.p_summary = action.summary
      const { data, error } = await supabase.rpc(requests[action.kind], args)
      if (error) throw error
      if (action.kind === 'import') return (Array.isArray(data) ? data[0] : data) as PartyRunSession | undefined
    },
    onSettled: () => queryClient.invalidateQueries({
      queryKey: ['party-runs', user?.id, groupId],
    }),
  })
}
