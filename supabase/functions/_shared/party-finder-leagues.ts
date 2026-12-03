import { corsHeaders } from './cors.ts'
import { PoeApiClient, type PoeLeague } from './poe-api-client.ts'
import { ensureFreshPoeAccessToken } from './poe-token-store.ts'
import { requireAuthenticatedUser } from './request-auth.ts'
import { createAdminClient } from './supabase-admin.ts'

interface FinderLeagueCache {
  public_leagues: string[]
  account_leagues: string[]
  public_fresh: boolean
  account_fresh: boolean
}

function finderResponse(body: object, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Cache-Control': 'private, no-store',
      'Content-Type': 'application/json',
    },
  })
}

export function eligibleFinderLeagueIds(leagues: PoeLeague[], now = Date.now()): string[] {
  return [...new Set(leagues.filter((league) =>
    typeof league?.id === 'string' &&
    league.id.length > 0 &&
    league.id.length <= 200 &&
    league.id === league.id.trim() &&
    (league.realm == null || league.realm === 'pc') &&
    (league.startAt == null || Date.parse(league.startAt) <= now) &&
    (league.endAt == null || Date.parse(league.endAt) > now) &&
    (league.rules == null ||
      (Array.isArray(league.rules) && !league.rules.some(rule => rule?.id === 'NoParties'))) &&
    !/^(?:HC )?SSF\b/i.test(league.id),
  ).map(({ id }) => id))]
}

async function loadFinderLeagueCache(
  admin: ReturnType<typeof createAdminClient>,
  userId: string | null,
): Promise<FinderLeagueCache> {
  const { data, error } = await admin.rpc('get_party_finder_league_directory', { p_user_id: userId })
  if (error || !data) throw new Error('Could not read the Finder league directory')
  return data as FinderLeagueCache
}

export async function finderLeagueDirectory(
  req: Request,
  includeAccount: boolean,
  suggestCharacter: boolean,
  loadPublicLeagues: () => Promise<PoeLeague[]>,
): Promise<Response> {
  const user = includeAccount ? await requireAuthenticatedUser(req) : null
  if (user instanceof Response) return user

  const userId = user?.id ?? null
  const admin = createAdminClient()
  const cached = await loadFinderLeagueCache(admin, userId)
  let accountClient: Promise<PoeApiClient> | undefined
  const getAccountClient = (id: string) => {
    accountClient ??= ensureFreshPoeAccessToken(id).then(token => new PoeApiClient(token))
    return accountClient
  }

  async function refreshPublicLeagues() {
    const observedAt = new Date().toISOString()
    const leagues = await loadPublicLeagues()
    // Recent challenge leagues lead the public picker when no workspace is active.
    const ordered = [...leagues].sort((a, b) =>
      (Date.parse(b?.startAt ?? '') || 0) - (Date.parse(a?.startAt ?? '') || 0),
    )
    const { error } = await admin.rpc('sync_party_finder_public_leagues', {
      p_leagues: eligibleFinderLeagueIds(ordered),
      p_verified_at: observedAt,
    })
    if (error) throw new Error('Could not refresh public Finder leagues')
  }

  async function refreshAccountLeagues(id: string) {
    const observedAt = new Date().toISOString()
    const client = await getAccountClient(id)
    const { leagues } = await client.getAccountLeagues()
    const { error } = await admin.rpc('sync_party_finder_account_leagues', {
      p_user_id: id,
      p_leagues: eligibleFinderLeagueIds(leagues),
      p_verified_at: observedAt,
    })
    if (error) throw new Error('Could not refresh account Finder leagues')
  }

  const [publicRefresh, accountRefresh] = await Promise.allSettled([
    cached.public_fresh ? undefined : refreshPublicLeagues(),
    userId && !cached.account_fresh ? refreshAccountLeagues(userId) : undefined,
  ])
  const refreshed = !cached.public_fresh || (userId && !cached.account_fresh)
    ? await loadFinderLeagueCache(admin, userId)
    : cached
  const accountUnavailable = accountRefresh.status === 'rejected'
  const accountLeagues = accountUnavailable ? [] : refreshed.account_leagues
  const publicLeagues = new Set(refreshed.public_leagues)
  const leagues = [
    ...refreshed.public_leagues.map(id => ({ id, is_private: false })),
    ...accountLeagues.filter(id => !publicLeagues.has(id)).map(id => ({ id, is_private: true })),
  ]

  if (publicRefresh.status === 'rejected' && publicLeagues.size === 0 && !leagues.length) {
    return finderResponse({ error: 'Could not load Finder leagues' }, 503)
  }

  let suggestedLeague: string | null = null
  if (userId && suggestCharacter && !accountUnavailable && leagues.length) {
    try {
      const { characters } = await (await getAccountClient(userId)).getCharacters()
      const league = characters.find(character => character.current)?.league
      suggestedLeague = leagues.find(option => option.id === league)?.id ?? null
    } catch {
      // Character suggestions are optional. The verified league picker is usable on its own.
    }
  }

  return finderResponse({
    leagues,
    suggested_league: suggestedLeague,
    ...(accountUnavailable ? { account_unavailable: true } : {}),
  })
}
