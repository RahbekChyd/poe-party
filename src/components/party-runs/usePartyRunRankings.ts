import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { supabase } from '../../lib/supabase'

export interface PartyRunRankingBoard {
  league: string
  week_start: string
  map_tier: number
  party_size: number
  activity: string
}

interface PartyRunRanking {
  public_alias: string
  rank: number
  maps: number
  sessions: number
}

export interface PartyRunRankingEntry {
  can_publish: boolean
  public_alias: string | null
  available_weeks: string[]
}

async function rankingRpc<T>(name: string, args: Record<string, unknown>, signal?: AbortSignal) {
  const request = supabase.rpc(name, args)
  const { data, error } = await (signal ? request.abortSignal(signal) : request)
  if (error) throw error
  return data as T
}

export function usePartyRunRankingBoards(enabled: boolean) {
  return useQuery({
    queryKey: ['party-run-rankings', 'boards'],
    enabled,
    retry: false,
    queryFn: ({ signal }) => rankingRpc<PartyRunRankingBoard[]>('list_party_run_ranking_boards', {}, signal),
  })
}

export function usePartyRunPublicRankings(board?: PartyRunRankingBoard) {
  return useQuery({
    queryKey: ['party-run-rankings', 'public', board],
    enabled: !!board,
    queryFn: ({ signal }) => rankingRpc<PartyRunRanking[]>('list_party_run_public_rankings', {
      p_league: board?.league, p_week_start: board?.week_start, p_map_tier: board?.map_tier,
      p_party_size: board?.party_size, p_activity: board?.activity,
    }, signal),
  })
}

export function usePartyRunRankingEntry(groupId: string, weekStart: string, enabled: boolean) {
  const { data: user } = useCurrentUser()
  return useQuery({
    queryKey: ['party-run-rankings', 'entry', user?.id, groupId, weekStart],
    enabled: !!user && enabled,
    gcTime: 0,
    retry: false,
    queryFn: ({ signal }) => rankingRpc<PartyRunRankingEntry>('get_party_run_ranking_entry', {
      p_group_id: groupId, p_week_start: weekStart,
    }, signal),
  })
}

export function usePartyRunRankingPublication(groupId: string, weekStart: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (publicAlias: string | null) => rankingRpc<void>('set_party_run_ranking_entry', {
      p_group_id: groupId, p_week_start: weekStart, p_public_alias: publicAlias,
    }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['party-run-rankings'] }),
  })
}
