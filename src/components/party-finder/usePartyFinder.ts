import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'

export interface FinderFields {
  title: string
  roles: string
  activity: string
  schedule: string
  gateway: string
  language: string
  loot_split: string
}

export interface FinderListing extends FinderFields {
  id: string
  game: 'poe1'
  league: string
  expires_at: string
}

interface FinderGroup {
  id: string
  name: string
  listing: FinderListing | null
  listing_id: string | null
  listing_open: boolean
}

interface FinderApplication {
  id: string
  listing_id: string
  title: string
  note: string
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn' | 'closed'
  is_applicant: boolean
  contact_name: string | null
  trial_played: boolean
  played_again: boolean
}

const publicKey = ['party-finder'] as const
const privateKey = ['party-finder-private'] as const

async function finderRpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args)
  if (error?.code === '23514' || error?.code === '23502') {
    throw new Error('Complete all required fields within their character limits.')
  }
  if (error) throw new Error(error.message)
  return data as T
}

export function usePartyFinderUser() {
  const [userId, setUserId] = useState<string | null>(null)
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
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [client])

  return userId
}

export function usePartyFinderListings(enabled = true) {
  return useQuery({
    queryKey: [...publicKey, 'listings'],
    queryFn: () => finderRpc<FinderListing[]>('list_party_finder_listings'),
    enabled,
    staleTime: 30_000,
  })
}

export function usePartyFinderLeague() {
  return useQuery({
    queryKey: [...publicKey, 'league'],
    queryFn: () => finderRpc<string | null>('get_party_finder_league'),
    staleTime: 30_000,
  })
}

export function usePartyFinderListing(listingId: string | undefined) {
  return useQuery({
    queryKey: [...publicKey, 'listing', listingId],
    queryFn: () => finderRpc<FinderListing | null>('get_party_finder_listing', {
      p_listing_id: listingId,
    }),
    enabled: !!listingId,
  })
}

export function usePartyFinderGroups(userId: string | null) {
  return useQuery({
    queryKey: [...privateKey, userId, 'groups'],
    queryFn: () => finderRpc<FinderGroup[]>('my_party_finder_groups'),
    enabled: !!userId,
    gcTime: 0,
  })
}

export function usePartyFinderApplications(userId: string | null) {
  return useQuery({
    queryKey: [...privateKey, userId, 'applications'],
    queryFn: () => finderRpc<FinderApplication[]>('my_party_finder_applications'),
    enabled: !!userId,
    gcTime: 0,
  })
}

type FinderAction =
  | { type: 'publish'; groupId: string; fields: FinderFields }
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
        case 'publish': {
          const fields = action.fields
          return finderRpc('publish_party_finder_listing', {
            p_group_id: action.groupId,
            p_title: fields.title,
            p_roles: fields.roles,
            p_activity: fields.activity,
            p_schedule: fields.schedule,
            p_gateway: fields.gateway,
            p_language: fields.language,
            p_loot_split: fields.loot_split,
          })
        }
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
