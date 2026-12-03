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
  ], now)

  deepStrictEqual(result, ['Covens', 'Private fixture (PL12345)'])
})
