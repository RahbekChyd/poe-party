import { deepStrictEqual, equal, ok } from 'node:assert/strict'
import { handlePartyFinderDiscord, readPartyFinderDiscordConfiguration } from './party-finder-discord.ts'

const listingId = '51000000-0000-0000-0000-000000000001'
const userId = '52000000-0000-0000-0000-000000000001'
const webhook = `https://discord.com/api/webhooks/${'0'.repeat(18)}/${'x'.repeat(60)}`
const origin = 'https://party-preview.example.invalid'
const listingUrl = `${origin}/party-finder/${listingId}`

function request(action: 'status' | 'post', extra: Record<string, unknown> = {}) {
  return new Request('https://edge.example.invalid/poe-party-finder-discord', {
    method: 'POST',
    body: JSON.stringify({ action, listing_id: listingId, ...extra }),
  })
}

function mockDependencies(fetcher: typeof fetch = async () => Response.json({ id: '0'.repeat(18) })) {
  let state = 'ready'
  return {
    configuration: () => readPartyFinderDiscordConfiguration('true', webhook, origin),
    authenticate: async () => ({ id: userId }),
    database: () => ({
      status: async () => state,
      claim: async (id: string, user: string) => {
        equal(id, listingId)
        equal(user, userId)
        if (state !== 'ready') return { status: state }
        state = 'uncertain'
        return { status: 'claimed', league: 'Covens', roles: ['carry', 'aurabot', 'carry', '@everyone', 'https://spam.example.invalid'] }
      },
      finish: async (id: string, result: 'posted' | 'rejected') => {
        equal(id, listingId)
        state = result
        return true
      },
    }),
    fetch: fetcher,
  }
}

Deno.test('Finder Discord accepts only an exact Discord webhook and HTTPS listing origin', () => {
  equal(readPartyFinderDiscordConfiguration(undefined, webhook, origin), null)
  equal(readPartyFinderDiscordConfiguration('true', webhook.replace('discord.com', 'discord.com.example.invalid'), origin), null)
  equal(readPartyFinderDiscordConfiguration('true', webhook.replace('/api/webhooks/', '/api/channels/'), origin), null)
  equal(readPartyFinderDiscordConfiguration('true', `${webhook}?thread_id=1`, origin), null)
  equal(readPartyFinderDiscordConfiguration('true', webhook, `${origin}/elsewhere`), null)
  equal(readPartyFinderDiscordConfiguration('true', webhook, origin.replace('https:', 'http:')), null)
  equal(readPartyFinderDiscordConfiguration('true', webhook, origin)?.webhook.search, '?wait=true')
})

Deno.test('Finder Discord skips the send path when disabled, unauthenticated or malformed', async () => {
  const dependencies = mockDependencies(() => {
    throw new Error('ordinary route must never send')
  })
  const disabled = await handlePartyFinderDiscord(request('post'), {
    ...dependencies, configuration: () => null, authenticate: () => { throw new Error('must not authenticate') },
  })
  deepStrictEqual(await disabled.json(), { status: 'unavailable' })
  const guest = await handlePartyFinderDiscord(request('post'), {
    ...dependencies, authenticate: async () => new Response(null, { status: 401 }),
  })
  equal(guest.status, 401)
  const malformed = await handlePartyFinderDiscord(request('post', { destination: 'https://other.example.invalid' }), dependencies)
  equal(malformed.status, 400)
})

Deno.test('Finder Discord sends only the canonical recruiting message and suppresses mentions', async () => {
  let sends = 0
  const dependencies = mockDependencies(async (url, init) => {
    sends++
    equal(String(url), `${webhook}?wait=true`)
    equal(init?.redirect, 'error')
    deepStrictEqual(JSON.parse(String(init?.body)), {
      content: `PoE Party recruiting · Covens\nOpen roles · Carry, Aurabot\n${listingUrl}`,
      allowed_mentions: { parse: [] },
      flags: 4 | 4096,
    })
    return Response.json({ id: '0'.repeat(18), content: 'provider-only' })
  })
  deepStrictEqual(await (await handlePartyFinderDiscord(request('status'), dependencies)).json(), { status: 'ready' })
  equal(sends, 0)
  const posted = await handlePartyFinderDiscord(request('post'), dependencies)
  equal(posted.headers.get('Cache-Control'), 'private, no-store')
  deepStrictEqual(await posted.json(), { status: 'posted' })
  deepStrictEqual(await (await handlePartyFinderDiscord(request('post'), dependencies)).json(), { status: 'posted' })
  equal(sends, 1)
})

Deno.test('Finder Discord leaves ambiguous provider outcomes reserved and hides provider details', async () => {
  let sends = 0
  const dependencies = mockDependencies(async () => {
    sends++
    throw new Error('opaque provider error')
  })
  const failed = await handlePartyFinderDiscord(request('post'), dependencies)
  deepStrictEqual(await failed.json(), { status: 'uncertain' })
  deepStrictEqual(await (await handlePartyFinderDiscord(request('post'), dependencies)).json(), { status: 'uncertain' })
  equal(sends, 1)

  const rejected = await handlePartyFinderDiscord(request('post'), mockDependencies(async () =>
    Response.json({ message: 'opaque provider error' }, { status: 429 }),
  ))
  deepStrictEqual(await rejected.json(), { status: 'rejected' })
})

Deno.test('Finder Discord reports an uncertain delivery if the receipt cannot be finalized', async () => {
  const dependencies = mockDependencies()
  const claimed = dependencies.database()
  const response = await handlePartyFinderDiscord(request('post'), {
    ...dependencies, database: () => ({ ...claimed, finish: async () => false }),
  })
  deepStrictEqual(await response.json(), { status: 'uncertain' })
  ok(response.ok)
})
