import { expect, test, userId } from './fixture'
import { mockApp, poe2GroupId, profileId } from './ui-data'

const characterId = '70000000-0000-0000-0000-000000000002'
const build = {
    id: profileId, user_id: userId, group_id: poe2GroupId, group_name: 'PoE2 Party', group_game: 'poe2',
    character_id: characterId, character_name: 'Duelist Fixture', class: 'Duelist', level: 81, league: 'Fixture League 2',
    visibility: 'public', last_synced_at: '2026-12-11T00:00:00Z', jewels: [], inventory: [],
    atlas_tree: { url: null, hashes: [], league: 'Fixture League 2' },
    gear: [{
      slot: 'Skill', name: '', typeLine: 'Whirling Assault', frameType: null, rarity: null,
      icon: '/gen/image/fixture/skill.png',
      properties: [], requirements: [], influences: [], sockets: [{ group: 0, color: 'W' }],
      implicitMods: [], explicitMods: [], fracturedMods: [], craftedMods: [], enchantMods: [], veiledMods: [], modifiers: [],
      socketedItems: [{ typeLine: 'Martial Tempo', icon: '/gen/image/fixture/support.png', support: true, level: null, quality: null }],
    }],
    passive_tree: {
      url: null, version: null, hashes: [123, 456], hashesEx: [], masteryEffects: [], jewelData: [],
      classId: null, ascendancyId: null, specialisations: { set2: [456] },
    },
}

for (const visibility of ['public', 'group_only'] as const) {
  test(`${visibility} PoE2 builds show loaded skill art and handle a broken support image`, async ({ page }) => {
    await mockApp(page, visibility === 'public' ? 'guest' : 'poe1')
    await page.route('https://web.poecdn.com/gen/image/fixture/support.png', (route) => route.abort('failed'))

    if (visibility === 'public') {
      await page.route('**/rest/v1/rpc/get_public_character_detail_preview', (route) => route.fulfill({ json: [build] }))
      await page.goto(`/preview/search/characters/${profileId}`)
      await expect(page.getByRole('heading', { name: build.character_name })).toBeVisible()
    } else {
      await page.route('**/rest/v1/characters?*', (route) => route.fulfill({ json: [{
        id: characterId, user_id: userId, name: build.character_name, class: build.class,
        level: build.level, group_id: poe2GroupId, league: build.league, is_active: true,
      }] }))
      await page.route('**/rest/v1/character_profile_snapshots?*', (route) => route.fulfill({ json: [{ ...build, visibility }] }))
      await page.goto('/dashboard/members')
      await page.getByRole('button', { name: /switch group/i }).click()
      await page.getByRole('menuitemradio', { name: 'PoE2 Fixture Party' }).click()
    }

    await expect(page.getByText('Weapon set 2 · 1 passive')).toBeVisible()
    const skill = page.getByRole('button', { name: 'Whirling Assault' })
    const art = skill.locator('img')
    await expect(art).toHaveAttribute('src', 'https://web.poecdn.com/gen/image/fixture/skill.png')
    await expect.poll(() => art.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
    await skill.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('Martial Tempo')).toBeVisible()
    await expect(dialog.locator('img[src$="support.png"]')).toHaveCount(0)
    await expect(dialog.getByText('Martial Tempo').locator('..').locator('[aria-hidden="true"]')).toBeVisible()
  })
}
