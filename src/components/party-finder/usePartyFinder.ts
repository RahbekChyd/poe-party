import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import type { PoeGame } from '../../lib/poe-game'
import type { FinderListingDetails } from './finderListingDetails'

export interface FinderFields {
  title: string
  roles: string
  activity: string
  gateway: string
  language: string
  loot_split: string
}

export interface FinderListing extends FinderFields {
  id: string
  game: PoeGame
  league: string
  is_private: boolean
  expires_at: string
  details?: FinderListingDetails | null
  viewer_is_party_member?: boolean
}

export interface FinderGroup {
  id: string
  name: string
  league: string
  is_private: boolean
  listing: FinderListing | null
  listing_id: string | null
  listing_open: boolean
}

export interface FinderApplication {
  id: string
  listing_id: string
  title: string
  league: string
  is_private: boolean
  note: string
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn' | 'closed'
  is_applicant: boolean
  contact_name: string | null
  trial_played: boolean
  played_again: boolean
}

const publicKey = ['party-finder'] as const
const privateKey = ['party-finder-private'] as const

type FinderUserId = string | null | undefined

interface FinderLeagueDirectory {
  leagues: { id: string; is_private: boolean }[]
  suggested_league: string | null
  account_unavailable?: boolean
}

function finderQueryScope(userId: FinderUserId) {
  return userId ? [...privateKey, userId] as const : publicKey
}

async function finderRpc<T>(name: string, args?: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const request = supabase.rpc(name, args)
  const { data, error } = await (signal ? request.abortSignal(signal) : request)
  if (error?.code === '23514' || error?.code === '23502') {
    throw new Error('Complete all required fields within their character limits.')
  }
  if (error) throw new Error(error.message)
  return data as T
}

export function usePartyFinderUser() {
  const [userId, setUserId] = useState<FinderUserId>(undefined)
  const client = useQueryClient()

  useEffect(() => {
    let active = true
    let receivedAuthEvent = false
    let previousUserId: string | null = null
    const updateUser = (id: string | null) => {
      if (previousUserId && previousUserId !== id) {
        client.removeQueries({ queryKey: [...privateKey, previousUserId] })
      }
      previousUserId = id
      setUserId(id)
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      receivedAuthEvent = true
      updateUser(session?.user.id ?? null)
    })
    void supabase.auth.getSession().then(({ data }) => {
      if (active && !receivedAuthEvent) updateUser(data.session?.user.id ?? null)
    }).catch(() => {
      if (active && !receivedAuthEvent) updateUser(null)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [client])

  return userId
}

export function usePartyFinderWorkspace(userId: FinderUserId, groupId: string | null) {
  return useQuery({
    queryKey: [...finderQueryScope(userId), 'workspace', groupId],
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.from('group_members')
        .select('group:groups(game, league)')
        .eq('user_id', userId!)
        .eq('group_id', groupId!)
        .abortSignal(signal)
      if (error) throw error
      return (data as unknown as { group: { game: string; league: string } | null }[])[0]?.group ?? null
    },
    enabled: !!userId && !!groupId,
    gcTime: 0,
  })
}

export function usePartyFinderLeagueDirectory(
  userId: FinderUserId,
  { game = 'poe1', enabled = true, suggestCharacter = false }:
    { game?: PoeGame; enabled?: boolean; suggestCharacter?: boolean } = {},
) {
  const queryKey = [...finderQueryScope(userId), game, 'leagues', suggestCharacter] as const
  return useQuery({
    queryKey,
    queryFn: async ({ signal, client }) => {
      const previous = client.getQueryData<FinderLeagueDirectory>(queryKey)
      const fetchSuggestion = !!userId && suggestCharacter && (!previous || previous.account_unavailable)
      const { data, error } = await supabase.functions.invoke<FinderLeagueDirectory>('poe-public-leagues', {
        body: {
          game,
          purpose: 'party-finder',
          include_account: !!userId,
          suggest_character: !!fetchSuggestion,
        },
        signal,
      })
      if (error || !data) throw error ?? new Error('League choices are unavailable.')
      return {
        ...data,
        suggested_league: fetchSuggestion ? data.suggested_league
          : data.leagues.find((league) => league.id === previous?.suggested_league)?.id ?? null,
      }
    },
    enabled: userId !== undefined && enabled,
    staleTime: userId ? 60_000 : 25 * 60_000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchInterval: userId ? 60_000 : false,
    gcTime: userId ? 0 : undefined,
  })
}

export function usePartyFinderListings(game: PoeGame, league: string | undefined, userId: FinderUserId) {
  return useQuery({
    queryKey: [...finderQueryScope(userId), game, 'listings', league],
    queryFn: async ({ signal }) => {
      const listings = await finderRpc<FinderListing[]>('list_party_finder_listings', {
        p_league: league,
        ...(game === 'poe2' && { p_game: game }),
      }, signal)
      return listings.filter(listing => listing.game === game && (!listing.is_private || (userId && game === 'poe1')))
    },
    enabled: userId !== undefined && !!league,
    staleTime: 30_000,
    refetchInterval: userId ? 60_000 : false,
    gcTime: userId ? 0 : undefined,
  })
}

export function usePartyFinderListing(listingId: string, userId: FinderUserId, enabled: boolean) {
  return useQuery({
    queryKey: [...finderQueryScope(userId), 'listing', listingId],
    queryFn: async ({ signal }) => {
      const listing = await finderRpc<FinderListing | null>('get_party_finder_listing', { p_listing_id: listingId }, signal)
      return !userId && listing?.is_private ? null : listing
    },
    enabled: userId !== undefined && enabled,
    refetchInterval: userId ? 60_000 : false,
    gcTime: userId ? 0 : undefined,
  })
}

export function usePartyFinderGroups(userId: FinderUserId, game: PoeGame, league: string | undefined) {
  return useQuery({
    queryKey: [...finderQueryScope(userId), game, 'groups', league],
    queryFn: ({ signal }) => finderRpc<FinderGroup[]>('my_party_finder_groups', {
      p_league: league,
      ...(game === 'poe2' && { p_game: game }),
    }, signal),
    enabled: !!userId && !!league,
    refetchInterval: userId ? 60_000 : false,
    gcTime: 0,
  })
}

export function usePartyFinderApplications(userId: FinderUserId, game: PoeGame, enabled: boolean) {
  return useQuery({
    queryKey: [...finderQueryScope(userId), game, 'applications'],
    queryFn: ({ signal }) => finderRpc<FinderApplication[]>('my_party_finder_applications',
      game === 'poe2' ? { p_game: game } : undefined, signal),
    enabled: !!userId && enabled,
    refetchInterval: userId ? 60_000 : false,
    gcTime: 0,
  })
}

type FinderAction =
  | { type: 'publish'; groupId: string; title: string; details: FinderListingDetails }
  | { type: 'close'; listingId: string }
  | { type: 'apply'; listingId: string; note: string }
  | { type: 'report'; listingId: string; reason: string }
  | {
    type: 'decide'
    applicationId: string
    action: 'accepted' | 'declined' | 'withdraw' | 'trial_played' | 'played_again'
  }

export function usePartyFinderAction() {
  const client = useQueryClient()
  return useMutation({
    gcTime: 0,
    mutationFn: async (action: FinderAction) => {
      switch (action.type) {
        case 'publish':
          return finderRpc('publish_party_finder_listing_details', {
            p_group_id: action.groupId,
            p_title: action.title,
            p_details: action.details,
          })
        case 'close':
          return finderRpc('close_party_finder_listing', { p_listing_id: action.listingId })
        case 'apply':
          return finderRpc('apply_to_party_finder_listing', {
            p_listing_id: action.listingId, p_note: action.note,
          })
        case 'report':
          return finderRpc('report_party_finder_listing', {
            p_listing_id: action.listingId, p_reason: action.reason,
          })
        case 'decide':
          return finderRpc('decide_party_finder_application', {
            p_application_id: action.applicationId, p_action: action.action,
          })
      }
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: publicKey }),
        client.invalidateQueries({ queryKey: privateKey }),
      ])
    },
  })
}
