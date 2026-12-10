import { corsHeaders, handleCors } from './cors.ts'

const listingIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const discordIdPattern = /^\d{17,20}$/
const webhookPath = /^\/api\/(?:v\d+\/)?webhooks\/\d{17,20}\/[A-Za-z0-9._-]{20,}$/
const publicStatuses = new Set(['unavailable', 'ready', 'posted', 'uncertain', 'rejected'])
const rejectedStatuses = new Set([400, 401, 403, 404, 429])
const maxFinderRoles = 8
const suppressEmbeds = 1 << 2
const suppressNotifications = 1 << 12

const roleLabels = new Map([
  ['carry', 'Carry'],
  ['mapper', 'Map clear'],
  ['bosser', 'Boss DPS'],
  ['aurabot', 'Aurabot'],
  ['cursebot', 'Cursebot'],
  ['mana_guardian', 'Mana Guardian'],
  ['crybot', 'Crybot'],
  ['banner_fortify', 'Banner / Fortify'],
  ['link_support', 'Link support'],
  ['debuff_support', 'Debuff support'],
  ['mine_support', 'Mine support'],
  ['culler', 'Culler'],
  ['resetter', '5-way resetter'],
  ['map_prep', 'Map prep / Atlas'],
  ['trader', 'Trader'],
  ['flexible', 'Flexible'],
])

interface DiscordConfiguration {
  webhook: URL
  listingOrigin: string
}

interface DiscordDatabase {
  status(listingId: string, userId: string): Promise<unknown>
  claim(listingId: string, userId: string): Promise<unknown>
  finish(listingId: string, result: 'posted' | 'rejected'): Promise<boolean>
}

interface DiscordDependencies {
  configuration: () => DiscordConfiguration | null
  authenticate: (request: Request) => Promise<{ id: string } | Response>
  database: () => DiscordDatabase
  fetch: typeof fetch
}

export function readPartyFinderDiscordConfiguration(
  enabled: string | undefined,
  webhookValue: string | undefined,
  listingOriginValue: string | undefined,
): DiscordConfiguration | null {
  if (enabled !== 'true' || !webhookValue || !listingOriginValue) return null
  try {
    const webhook = new URL(webhookValue)
    const origin = new URL(listingOriginValue)
    if (webhook.origin !== 'https://discord.com' || webhook.username || webhook.password ||
      webhook.search || webhook.hash || !webhookPath.test(webhook.pathname) ||
      origin.protocol !== 'https:' || origin.username || origin.password ||
      origin.pathname !== '/' || origin.search || origin.hash) return null

    webhook.searchParams.set('wait', 'true')
    return { webhook, listingOrigin: origin.origin }
  } catch {
    return null
  }
}

function reply(status: string, httpStatus = 200) {
  return new Response(JSON.stringify({ status }), {
    status: httpStatus,
    headers: {
      ...corsHeaders,
      'Cache-Control': 'private, no-store',
      'Content-Type': 'application/json',
    },
  })
}

function listingPayload(listingUrl: URL, league: string, roles: unknown) {
  const recruitingRoles = Array.isArray(roles)
    ? [...new Set(roles.flatMap(role => typeof role === 'string' ? roleLabels.get(role) ?? [] : []))].slice(0, maxFinderRoles)
    : []
  const safeLeague = league.normalize('NFKC').replace(/[^\p{L}\p{M}\p{N} -]+/gu, ' ').trim().slice(0, 100)
  return {
    content: [
      safeLeague ? `PoE Party recruiting · ${safeLeague}` : 'PoE Party recruiting',
      recruitingRoles.length ? `Open roles · ${recruitingRoles.join(', ')}` : '',
      listingUrl.href,
    ].filter(Boolean).join('\n'),
    // Keep the web link authoritative and suppress pings and previews from the relay.
    allowed_mentions: { parse: [] },
    flags: suppressEmbeds | suppressNotifications,
  }
}

async function deliverRecruitingPost(
  configuration: DiscordConfiguration,
  listingId: string,
  league: string,
  roles: unknown,
  send: typeof fetch,
): Promise<'posted' | 'rejected' | 'uncertain'> {
  try {
    const listingUrl = new URL(`/party-finder/${listingId}`, configuration.listingOrigin)
    const response = await send(configuration.webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
      body: JSON.stringify(listingPayload(listingUrl, league, roles)),
    })
    if (!response.ok) {
      await response.body?.cancel()
      return rejectedStatuses.has(response.status) ? 'rejected' : 'uncertain'
    }

    // With wait=true Discord returns the created message. No provider data is stored.
    const message = await response.json() as { id?: unknown } | null
    return typeof message?.id === 'string' && discordIdPattern.test(message.id) ? 'posted' : 'uncertain'
  } catch {
    return 'uncertain'
  }
}

export async function handlePartyFinderDiscord(request: Request, dependencies: DiscordDependencies) {
  const preflight = handleCors(request)
  if (preflight) return preflight
  if (request.method !== 'POST') return reply('unavailable', 405)

  const configuration = dependencies.configuration()
  if (!configuration) return reply('unavailable')

  try {
    const user = await dependencies.authenticate(request)
    if (user instanceof Response) return user

    const input = await request.json().catch(() => null) as Record<string, unknown> | null
    if (!input || Object.keys(input).length !== 2 ||
      (input.action !== 'status' && input.action !== 'post') ||
      typeof input.listing_id !== 'string' || !listingIdPattern.test(input.listing_id)) {
      return reply('unavailable', 400)
    }

    const listingId = input.listing_id.toLowerCase()
    const database = dependencies.database()
    if (input.action === 'status') {
      const status = await database.status(listingId, user.id)
      return typeof status === 'string' && publicStatuses.has(status)
        ? reply(status)
        : reply('unavailable', 503)
    }

    const claim = await database.claim(listingId, user.id) as { status?: unknown; league?: unknown; roles?: unknown } | null
    if (claim?.status !== 'claimed' || typeof claim.league !== 'string') {
      return typeof claim?.status === 'string' && publicStatuses.has(claim.status) && claim.status !== 'ready'
        ? reply(claim.status)
        : reply('unavailable', 503)
    }

    const result = await deliverRecruitingPost(configuration, listingId, claim.league, claim.roles, dependencies.fetch)
    if (result === 'uncertain') return reply(result)

    // The durable claim already blocks retries if the provider responded but saving its result failed.
    const finalized = await database.finish(listingId, result).catch(() => false)
    return reply(finalized ? result : 'uncertain')
  } catch {
    return reply('unavailable', 503)
  }
}
