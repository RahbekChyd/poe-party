import type { PoeLeague } from '../_shared/poe-api-client.ts'
import { getPoeRealm, type PoeGame } from '../_shared/poe-game.ts'
import { getPoeServiceAccessToken, invalidatePoeServiceAccessToken } from '../_shared/poe-service-token.ts'

const POE_API_BASE = 'https://api.pathofexile.com'
const POE_WEBSITE_BASE = 'https://www.pathofexile.com'
const POE2_ECONOMY_LEAGUES_URL = 'https://poe.ninja/poe2/api/economy/leagues'
const CATALOG_TTL_MS = 5 * 60 * 1000

type PublicLeagueCatalog = {
  leagues: PoeLeague[]
  source: 'official' | 'legacy-poe1-fallback' | 'poe-ninja-poe2-fallback'
}

function getUserAgent(): string {
  const clientId = Deno.env.get('POE_CLIENT_ID') ?? 'poe-party'
  const contact = Deno.env.get('POE_CONTACT') ?? 'support@poe-party.com'
  return `OAuth ${clientId}/1.0.0 (contact: ${contact})`
}

function normalizeLeagueResponse(payload: unknown): PoeLeague[] {
  if (Array.isArray(payload)) return payload as PoeLeague[]
  if (payload && typeof payload === 'object' && 'leagues' in payload && Array.isArray(payload.leagues)) {
    return payload.leagues as PoeLeague[]
  }
  return []
}

function isLeagueIdentifier(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && id.length <= 200 && id === id.trim() && !/\p{Cc}/u.test(id)
}

async function fetchPoe2EconomyLeagues(fetcher: typeof fetch): Promise<PoeLeague[]> {
  const response = await fetcher(POE2_ECONOMY_LEAGUES_URL, {
    headers: { Accept: 'application/json', 'User-Agent': getUserAgent() },
    redirect: 'error',
    signal: AbortSignal.timeout(5_000),
  })
  if (!response.ok) throw new Error(`PoE2 economy leagues request failed with ${response.status}`)

  const payload: unknown = await response.json()
  if (!Array.isArray(payload)) throw new Error('Invalid PoE2 economy leagues response')

  const leagueIds = new Set<string>()
  for (const row of payload) {
    const id: unknown = row?.id
    if (!isLeagueIdentifier(id)) throw new Error('Invalid PoE2 economy league identifier')
    if (/\(PL\d+\)$/i.test(id) || /\b(?:SSF|Solo Self-Found)\b/i.test(id)) continue
    leagueIds.add(id)
  }
  if (!leagueIds.size) throw new Error('No public PoE2 economy leagues available')
  return [...leagueIds].map(id => ({ id, realm: 'poe2' }))
}

export function createPublicLeagueLookup(
  fetcher: typeof fetch = fetch,
  getServiceAccessToken = getPoeServiceAccessToken,
) {
  const cache = new Map<PoeGame, { result: Promise<PublicLeagueCatalog>; expiresAt: number }>()

  async function load(game: PoeGame): Promise<PublicLeagueCatalog> {
    const realm = getPoeRealm(game)
    try {
      const serviceToken = await getServiceAccessToken(['service:leagues'])
      const response = await fetcher(`${POE_API_BASE}/league?type=main&realm=${realm}`, {
        headers: { Authorization: `Bearer ${serviceToken}`, 'User-Agent': getUserAgent() },
        redirect: 'error',
        signal: AbortSignal.timeout(5_000),
      })
      if (response.status === 401) invalidatePoeServiceAccessToken(serviceToken)
      if (!response.ok) throw new Error(`Official PoE leagues request failed with ${response.status}`)

      const leagues = normalizeLeagueResponse(await response.json())
      if (game === 'poe1') return { leagues, source: 'official' }
      const poe2Leagues = leagues
        .filter(league => isLeagueIdentifier(league?.id) && (league.realm == null || league.realm === realm))
        .map(league => ({ ...league, realm }))
      if (poe2Leagues.length) return { leagues: poe2Leagues, source: 'official' }
    } catch {
      // Some applications have account authorization without the service grant.
    }

    if (game === 'poe2') {
      return { leagues: await fetchPoe2EconomyLeagues(fetcher), source: 'poe-ninja-poe2-fallback' }
    }

    const response = await fetcher(`${POE_WEBSITE_BASE}/api/leagues?type=main&realm=pc`, {
      headers: {
        'User-Agent': getUserAgent(),
        'X-Requested-With': 'XMLHttpRequest',
        Origin: POE_WEBSITE_BASE,
        Referer: `${POE_WEBSITE_BASE}/account/characters`,
      },
      signal: AbortSignal.timeout(5_000),
    })
    if (!response.ok) throw new Error(`Legacy PoE1 leagues request failed with ${response.status}`)
    return { leagues: normalizeLeagueResponse(await response.json()), source: 'legacy-poe1-fallback' }
  }

  return function getPublicLeagues(game: PoeGame): Promise<PublicLeagueCatalog> {
    const existing = cache.get(game)
    if (existing && existing.expiresAt > Date.now()) return existing.result

    const entry = { result: load(game), expiresAt: Infinity }
    cache.set(game, entry)
    void entry.result.then(
      () => { entry.expiresAt = Date.now() + CATALOG_TTL_MS },
      () => { cache.delete(game) },
    )
    return entry.result
  }
}
