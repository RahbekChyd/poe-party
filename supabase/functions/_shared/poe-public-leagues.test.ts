import { deepStrictEqual, rejects, strictEqual } from 'node:assert/strict'
import { createPublicLeagueLookup } from '../poe-public-leagues/catalog.ts'
import { invalidatePoeServiceAccessToken } from './poe-service-token.ts'

const POE2_ECONOMY_URL = 'https://poe.ninja/poe2/api/economy/leagues'

Deno.test('a denied GGG service grant uses a credential-free PoE2 catalog and shares it across requests', async () => {
  const requests: string[] = []
  let tokenRequests = 0
  const lookup = createPublicLeagueLookup((input, init) => {
    requests.push(String(input))
    const headers = new Headers(init?.headers)
    strictEqual(headers.has('Authorization'), false)
    strictEqual(headers.has('Cookie'), false)
    return Promise.resolve(Response.json([
      { id: 'Launch league', name: 'Launch league' },
      { id: 'Hardcore', name: 'Hardcore' },
      { id: 'Early Access', name: 'Early Access' },
      { id: 'Standard', name: 'Standard' },
      { id: 'Launch league', name: 'Duplicate' },
      { id: 'Private fixture (PL12345)' },
      { id: 'HC SSF Launch league' },
    ]))
  }, scopes => {
    deepStrictEqual(scopes, ['service:leagues'])
    tokenRequests++
    return Promise.reject(new Error('The specified grant type is unavailable to this client'))
  })

  const initial = lookup('poe2')
  strictEqual(lookup('poe2'), initial)
  deepStrictEqual(await initial, {
    source: 'poe-ninja-poe2-fallback',
    leagues: ['Launch league', 'Hardcore', 'Early Access', 'Standard'].map(id => ({ id, realm: 'poe2' })),
  })
  strictEqual(lookup('poe2'), initial)
  strictEqual(tokenRequests, 1)
  deepStrictEqual(requests, [POE2_ECONOMY_URL])
})

Deno.test('the official catalog stays first and a GGG service token with no expiry is reused until rejected', async () => {
  const originalFetch = globalThis.fetch
  const originalClientId = Deno.env.get('POE_CLIENT_ID')
  const originalClientSecret = Deno.env.get('POE_CLIENT_SECRET')
  Deno.env.set('POE_CLIENT_ID', 'fixture-client')
  Deno.env.set('POE_CLIENT_SECRET', 'fixture-secret')
  let tokenRequests = 0
  let rejectOfficialToken = false
  globalThis.fetch = (input, init) => {
    if (String(input) === 'https://www.pathofexile.com/oauth/token') {
      tokenRequests++
      strictEqual(new URLSearchParams(init?.body as URLSearchParams).get('grant_type'), 'client_credentials')
      return Promise.resolve(Response.json({ access_token: `fixture-service-${tokenRequests}`, expires_in: null }))
    }
    if (String(input) === POE2_ECONOMY_URL) {
      strictEqual(rejectOfficialToken, true)
      return Promise.resolve(Response.json([{ id: 'Standard' }]))
    }
    strictEqual(String(input), 'https://api.pathofexile.com/league?type=main&realm=poe2')
    strictEqual(new Headers(init?.headers).get('Authorization'), `Bearer fixture-service-${tokenRequests}`)
    if (rejectOfficialToken) return Promise.resolve(new Response(null, { status: 401 }))
    return Promise.resolve(Response.json({ leagues: [{ id: 'Standard' }, { id: 'Wrong game', realm: 'pc' }] }))
  }

  try {
    const official = { source: 'official', leagues: [{ id: 'Standard', realm: 'poe2' }] }
    deepStrictEqual(await createPublicLeagueLookup()('poe2'), official)
    deepStrictEqual(await createPublicLeagueLookup()('poe2'), official)
    strictEqual(tokenRequests, 1)

    rejectOfficialToken = true
    strictEqual((await createPublicLeagueLookup()('poe2')).source, 'poe-ninja-poe2-fallback')
    rejectOfficialToken = false
    deepStrictEqual(await createPublicLeagueLookup()('poe2'), official)
    strictEqual(tokenRequests, 2)
  } finally {
    invalidatePoeServiceAccessToken('fixture-service-1')
    invalidatePoeServiceAccessToken('fixture-service-2')
    globalThis.fetch = originalFetch
    if (originalClientId == null) Deno.env.delete('POE_CLIENT_ID')
    else Deno.env.set('POE_CLIENT_ID', originalClientId)
    if (originalClientSecret == null) Deno.env.delete('POE_CLIENT_SECRET')
    else Deno.env.set('POE_CLIENT_SECRET', originalClientSecret)
  }
})

Deno.test('PoE1 fallback remains separate from the PoE2 catalog', async () => {
  const requests: string[] = []
  const lookup = createPublicLeagueLookup((input) => {
    requests.push(String(input))
    const league = String(input) === POE2_ECONOMY_URL ? { id: 'PoE2 league' } : { id: 'PoE1 league', realm: 'pc' }
    return Promise.resolve(Response.json([league]))
  }, () => Promise.reject(new Error('No service grant')))

  deepStrictEqual(await lookup('poe1'), {
    source: 'legacy-poe1-fallback',
    leagues: [{ id: 'PoE1 league', realm: 'pc' }],
  })
  strictEqual((await lookup('poe2')).leagues[0].realm, 'poe2')
  deepStrictEqual(requests, ['https://www.pathofexile.com/api/leagues?type=main&realm=pc', POE2_ECONOMY_URL])
})

Deno.test('invalid and empty fallback catalogs are rejected and a later lookup can retry', async () => {
  const payloads = [
    [{ id: 'Valid league' }, { id: ' Bad identifier' }],
    [{ id: 'Private only (PL12345)' }],
    [{ id: 'Valid league' }],
  ]
  const lookup = createPublicLeagueLookup(() => Promise.resolve(Response.json(payloads.shift())),
    () => Promise.reject(new Error('No service grant')))

  await rejects(lookup('poe2'), /Invalid PoE2 economy league identifier/)
  await rejects(lookup('poe2'), /No public PoE2 economy leagues available/)
  deepStrictEqual((await lookup('poe2')).leagues, [{ id: 'Valid league', realm: 'poe2' }])
})
