import { expect, test, userId } from './fixture'
import { mockApp, poe2GroupId, profileId } from './ui-data'

test('public PoE2 builds show skills, supports, and weapon-set passives', async ({ page }) => {
  await mockApp(page)
  await page.route('**/rest/v1/rpc/get_public_character_detail_preview', (route) => route.fulfill({ json: [{
    id: profileId, user_id: userId, group_id: poe2GroupId, group_name: 'PoE2 Party', group_game: 'poe2',
    character_name: 'Duelist Fixture', class: 'Duelist', level: 81, league: 'Standard',
    visibility: 'public', last_synced_at: '2026-12-11T00:00:00Z',
    gear: [{
      slot: 'Skill', name: '', typeLine: 'Whirling Assault', frameType: null, rarity: null,
      properties: [], requirements: [], influences: [], sockets: [{ group: 0, color: 'W' }],
      implicitMods: [], explicitMods: [], fracturedMods: [], craftedMods: [], enchantMods: [], veiledMods: [], modifiers: [],
      socketedItems: [{ typeLine: 'Martial Tempo', support: true, level: null, quality: null }],
    }],
    passive_tree: {
      url: null, version: null, hashes: [123, 456], hashesEx: [], masteryEffects: [], jewelData: [],
      classId: null, ascendancyId: null, specialisations: { set2: [456] },
    },
  }] }))

  await page.goto(`/preview/search/characters/${profileId}`)
  await expect(page.getByRole('heading', { name: 'Duelist Fixture' })).toBeVisible()
  await expect(page.getByText('Weapon set 2 · 1 passive')).toBeVisible()
  await page.getByRole('button', { name: 'Whirling Assault' }).click()
  await expect(page.getByRole('dialog').getByText('Martial Tempo')).toBeVisible()
})
