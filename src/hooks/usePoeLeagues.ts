import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { queryKeys } from '../lib/queryKeys'
import { useMyProfile } from './useCurrentUser'
import { getPoeGameCapabilities, getPoeRealm, type PoeGame } from '../lib/poe-game'
import { fetchNinjaEconomyLeagueIds } from '../lib/poe-ninja-client'

interface PoeApiLeague {
  id: string
  realm?: string | null
  startAt?: string
  endAt?: string | null
}

export interface PoeLeagueOption {
  id: string
  label: string
  group: 'current' | 'recent' | 'permanent'
}

const PUBLIC_PERMANENT_IDS = new Set(['Standard', 'Hardcore'])
export const POE2_EARLY_ACCESS_LEAGUE_IDS = new Set(['Early Access', 'HC Early Access'])
const POE2_PUBLIC_PERMANENT_IDS = new Set([...PUBLIC_PERMANENT_IDS, ...POE2_EARLY_ACCESS_LEAGUE_IDS])
const PERMANENT_IDS = new Set([...PUBLIC_PERMANENT_IDS, 'SSF Standard', 'SSF Hardcore'])

function publicPermanentLeagueIds(game: PoeGame) {
  return game === 'poe2' ? POE2_PUBLIC_PERMANENT_IDS : PUBLIC_PERMANENT_IDS
}

export function getPermanentPoeLeagueOptions(): PoeLeagueOption[] {
  return Array.from(PUBLIC_PERMANENT_IDS, (id) => ({ id, label: id, group: 'permanent' }))
}

function isLeagueId(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && id === id.trim()
}

function formatPublicLeagues(leagues: PoeApiLeague[], game: PoeGame): PoeLeagueOption[] {
  const now = Date.now()
  const publicPermanentIds = publicPermanentLeagueIds(game)
  const permanent = leagues.filter((league) => publicPermanentIds.has(league.id))
  const temp = leagues.filter(
    (league) => !PERMANENT_IDS.has(league.id) && !publicPermanentIds.has(league.id),
  )

  temp.sort(
    (left, right) =>
      new Date(right.startAt ?? 0).getTime() - new Date(left.startAt ?? 0).getTime(),
  )

  const current = temp.filter((league) => !league.endAt || new Date(league.endAt).getTime() > now)
  const past = temp.filter((league) => !!league.endAt && new Date(league.endAt).getTime() <= now)

  return [
    ...current.map((league) => ({ id: league.id, label: league.id, group: 'current' as const })),
    ...past
      .slice(0, 1)
      .map((league) => ({ id: league.id, label: league.id, group: 'recent' as const })),
    ...permanent.map((league) => ({ id: league.id, label: league.id, group: 'permanent' as const })),
  ]
}

async function fetchEdgePublicLeagues(game: PoeGame): Promise<PoeLeagueOption[]> {
  const { data, error } = await supabase.functions.invoke('poe-public-leagues', {
    body: { game },
    signal: AbortSignal.timeout(5_000),
  })
  if (error) throw error

  const leagues = Array.isArray(data?.leagues) ? (data.leagues as PoeApiLeague[]) : []
  const realm = getPoeRealm(game)
  return formatPublicLeagues(leagues.filter(
    (league) => isLeagueId(league?.id) && (league.realm == null || league.realm === realm),
  ), game)
}

async function fetchPoeLeagues(game: PoeGame): Promise<PoeLeagueOption[]> {
  const publicLeagues = await fetchEdgePublicLeagues(game).catch(() => [])
  if (publicLeagues.length > 0) return publicLeagues

  const ids = await fetchNinjaEconomyLeagueIds(game)
  const leagues = [...new Set(ids)].filter(
    (id) => isLeagueId(id) && !/\(PL\d+\)$|\b(?:SSF|Solo Self-Found)\b/i.test(id),
  )
  if (!leagues.length) throw new Error('Public league list is empty')
  return formatPublicLeagues(leagues.map((id) => ({ id })), game)
}

async function fetchAccountLeagues(game: PoeGame): Promise<PoeLeagueOption[]> {
  const { data, error } = await supabase.functions.invoke('poe-account-leagues', { body: { game } })
  if (error) throw error

  const leagues = Array.isArray(data?.leagues) ? (data.leagues as PoeApiLeague[]) : []
  const now = Date.now()

  const permanent = leagues.filter((league) => PERMANENT_IDS.has(league.id))
  const temp = leagues.filter((league) => !PERMANENT_IDS.has(league.id))

  temp.sort(
    (left, right) =>
      new Date(right.startAt ?? 0).getTime() - new Date(left.startAt ?? 0).getTime(),
  )

  const current = temp.filter((league) => !league.endAt || new Date(league.endAt).getTime() > now)
  const past = temp.filter((league) => !!league.endAt && new Date(league.endAt).getTime() <= now)

  return [
    ...current.map((league) => ({ id: league.id, label: league.id, group: 'current' as const })),
    ...past
      .slice(0, 1)
      .map((league) => ({ id: league.id, label: league.id, group: 'recent' as const })),
    ...permanent.map((league) => ({
      id: league.id,
      label: league.id,
      group: 'permanent' as const,
    })),
  ]
}

async function fetchPreferredLeagues(game: PoeGame, hasOAuthAccess: boolean): Promise<PoeLeagueOption[]> {
  const capabilities = getPoeGameCapabilities(game)

  if (!capabilities.supportsAccountLeagues || !hasOAuthAccess) {
    return fetchPoeLeagues(game)
  }

  try {
    const accountLeagues = await fetchAccountLeagues(game)
    if (accountLeagues.length > 0) {
      return accountLeagues
    }
  } catch (error) {
    console.warn('Falling back to public leagues list:', error)
  }

  return fetchPoeLeagues(game)
}

export function usePoeLeagues(game: PoeGame = 'poe1') {
  const { data: profile } = useMyProfile()
  const hasOAuthAccess = !!profile?.poe_token_expires_at
  const capabilities = getPoeGameCapabilities(game)
  const source: 'account' | 'public' =
    hasOAuthAccess && capabilities.supportsAccountLeagues ? 'account' : 'public'

  return useQuery({
    queryKey: [...queryKeys.poe.leagues(game, source)],
    queryFn: () => fetchPreferredLeagues(game, hasOAuthAccess),
    staleTime: 1000 * 60 * 30,
    retry: false,
  })
}
