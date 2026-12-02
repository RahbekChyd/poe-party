import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { supabase } from '../../lib/supabase'
import type { PartyRunLogReview, PartyRunManualReview } from '../../lib/party-run-log'

export type PartyRunReview = PartyRunLogReview | PartyRunManualReview

export interface PartyRunSession {
  id: string
  group_id: string
  recorder_id: string
  participant_ids: string[]
  strategy_context: {
    id: string
    name: string
    atlas_tree_url: string | null
    setup_cutoff_at: string
  } | null
  started_at: string
  finished_at: string | null
  status: 'active' | 'review' | 'completed' | 'discarded'
  review_summary: PartyRunReview | null
}

export function usePartyRunPilot(groupId: string | null) {
  const { data: user } = useCurrentUser()
  return useQuery({
    queryKey: ['party-runs', user?.id, groupId, 'pilot'],
    enabled: !!groupId && !!user,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('party_run_pilot_enabled', { p_group_id: groupId })
      if (error) throw error
      return data === true
    },
  })
}

export function usePartyRuns(groupId: string, enabled: boolean, poll = false) {
  const { data: user } = useCurrentUser()
  return useQuery({
    queryKey: ['party-runs', user?.id, groupId, 'sessions'],
    enabled: !!user && enabled,
    staleTime: 15_000,
    refetchInterval: poll ? 15_000 : false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('list_party_run_sessions', { p_group_id: groupId })
      if (error) throw error
      return data as PartyRunSession[]
    },
  })
}

type RunAction =
  | { kind: 'start'; id: string; recorderId: string; participants: string[] }
  | { kind: 'finish' | 'discard'; id: string }
  | { kind: 'save'; id: string; summary: PartyRunReview }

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
      } as const
      const args: Record<string, unknown> = { p_session_id: action.id }
      if (action.kind === 'start') {
        Object.assign(args, {
          p_group_id: groupId,
          p_recorder_id: action.recorderId,
          p_participant_ids: action.participants,
        })
      }
      if (action.kind === 'save') args.p_summary = action.summary
      const { error } = await supabase.rpc(requests[action.kind], args)
      if (error) throw error
    },
    onSettled: () => queryClient.invalidateQueries({
      queryKey: ['party-runs', user?.id, groupId, 'sessions'],
    }),
  })
}
