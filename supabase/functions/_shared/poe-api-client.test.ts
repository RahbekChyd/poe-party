import { deepStrictEqual } from 'node:assert/strict'
import { PoeApiClient } from './poe-api-client.ts'

Deno.test('character requests use the PC default and explicit PoE2 realm path', async () => {
  const originalFetch = globalThis.fetch
  const requests: string[] = []
  globalThis.fetch = (input) => {
    requests.push(String(input))
    return Promise.resolve(Response.json({ characters: [], character: null }))
  }

  try {
    const client = new PoeApiClient('fixture-token')
    await client.getCharacters()
    await client.getCharacters('pc')
    await client.getCharacters('poe2')
    await client.getCharacter('Fixture Character#1', 'pc')
    await client.getCharacter('Fixture Character#1', 'poe2')
    await client.getAccountLeagues()
    await client.getAccountLeagues(undefined, 'poe2')

    deepStrictEqual(requests, [
      'https://api.pathofexile.com/character',
      'https://api.pathofexile.com/character',
      'https://api.pathofexile.com/character/poe2',
      'https://api.pathofexile.com/character/Fixture%20Character%231',
      'https://api.pathofexile.com/character/poe2/Fixture%20Character%231',
      'https://api.pathofexile.com/account/leagues',
      'https://api.pathofexile.com/account/leagues/poe2',
    ])
  } finally {
    globalThis.fetch = originalFetch
  }
})
