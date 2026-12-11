import { deepStrictEqual } from 'node:assert/strict'
import { eligibleFinderLeagueIds } from './party-finder-leagues.ts'

const now = Date.parse('2026-12-03T10:00:00Z')

Deno.test('Finder keeps active PC leagues that support parties', () => {
  const result = eligibleFinderLeagueIds([
    { id: 'Covens', realm: 'pc' },
    { id: 'Private fixture (PL12345)', realm: 'pc', endAt: '2026-12-04T00:00:00Z' },
    { id: 'Solo event', realm: 'pc', rules: [{ id: 'NoParties' }] },
    { id: 'SSF Covens', realm: 'pc' },
    { id: 'Hardcore', realm: 'xbox' },
    { id: 'Upcoming', realm: 'pc', startAt: '2026-12-04T00:00:00Z' },
    { id: 'Ended', realm: 'pc', endAt: '2026-12-03T10:00:00Z' },
    { id: 'Invalid expiration', realm: 'pc', endAt: 'unknown' },
    { id: 'Covens', realm: 'pc' },
  ], 'poe1', now)

  deepStrictEqual(result, ['Covens', 'Private fixture (PL12345)'])
})

Deno.test('PoE2 Finder only keeps eligible leagues from its requested realm', () => {
  const result = eligibleFinderLeagueIds([
    { id: 'Standard', realm: 'poe2' },
    { id: 'Realm omitted' },
    { id: 'Standard in PoE1', realm: 'pc' },
    { id: 'Private fixture (PL12345)', realm: 'poe2' },
    { id: 'Solo event', realm: 'poe2', rules: [{ id: 'NoParties' }] },
    { id: 'HC SSF Fixture', realm: 'poe2' },
    { id: 'Upcoming', realm: 'poe2', startAt: '2026-12-04T00:00:00Z' },
    { id: 'Ended', realm: 'poe2', endAt: '2026-12-03T10:00:00Z' },
  ], 'poe2', now)

  deepStrictEqual(result, ['Standard', 'Realm omitted'])
})
