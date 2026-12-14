import { expect, test, userId } from './fixture'
import { mockApp, poe2GroupId, profileId } from './ui-data'

const characterId = '70000000-0000-0000-0000-000000000002'
const build = {
  id: profileId, user_id: userId, group_id: poe2GroupId, group_name: 'PoE2 Party', group_game: 'poe2',
  character_id: characterId, character_name: 'Duelist Fixture', class: 'Duelist', level: 81, league: 'Fixture League 2',
  visibility: 'public', last_synced_at: '2026-12-11T00:00:00Z', inventory: [],
  atlas_tree: { url: null, hashes: [], league: 'Fixture League 2' },
  passive_tree: {
    url: null, version: null, hashes: [123, 456], hashesEx: [], masteryEffects: [], jewelData: [],
    classId: null, ascendancyId: null, specialisations: { set2: [456] },
  },
}

const item = {
  name: '', frameType: null, rarity: null, icon: null,
  properties: [], requirements: [], influences: [], sockets: [], socketedItems: [],
  implicitMods: [], explicitMods: [], fracturedMods: [], craftedMods: [], enchantMods: [], veiledMods: [], modifiers: [],
}
const skill = {
  ...item, slot: 'Skill', typeLine: 'Whirling Assault', icon: '/gen/image/fixture/skill.png',
  sockets: Array.from({ length: 3 }, () => ({ group: 0, color: 'W' })),
}
const supports = [
  { typeLine: 'Martial Tempo', icon: '/gen/image/fixture/support.png', support: true, level: null, quality: null },
  { typeLine: 'Blind', icon: '/gen/image/fixture/blind.png', support: true, level: 18, quality: '+15%' },
]
const weapon = {
  ...item, name: 'Fate Branch', typeLine: 'Long Quarterstaff', slot: 'Weapon', rarity: 'Rare',
  requirements: [{ name: 'Level', values: ['65'] }], explicitMods: ['Adds 6 to 10 Cold Damage', '+27 to Dexterity'],
  implicitMods: ['18% increased Stun Buildup'], craftedMods: ['+23 to Accuracy Rating'],
}
const runeMods = ['20% increased Physical Damage']
const bondedMods = ['Gain 8% of Damage as Extra Fire Damage']
const augments = [
  { typeLine: 'Iron Rune', socket: 0, icon: '/gen/image/fixture/rune.png' },
  { typeLine: 'Soul Core of Azcapa', socket: 2, icon: '/gen/image/fixture/core.png' },
  { typeLine: 'Primal Talisman', socket: 3, icon: '/gen/image/fixture/talisman.png' },
]
const sockets = ['rune', null, 'soulcore', 'primaltalisman'].map(item => ({ group: 0, color: null, type: 'rune', item }))
const jewel = { ...item, name: 'Storm Splinter', typeLine: 'Emerald', slot: 'Jewel', rarity: 'Magic' }
const mutation = '12% increased Attack Speed'
const charm = { ...item, slot: 'Charm 1', typeLine: 'Thawing Charm', utilityMods: ['Grants Immunity to Freeze'] }

// Public projections have no raw_character or item IDs. These fields must stand on their own.
const projected = {
  ...build,
  gear: [
    {
      ...weapon, sockets, socketedItems: augments, runeMods, bondedMods, sanctified: true,
      properties: [{ name: 'Physical Damage', values: ['105-181'], valueColors: [1] }],
      explicitModFlags: [{ fractured: true }, { desecrated: true }],
      grantedSkills: [{ name: 'Grants Skill', values: ['Level 15 Freezing Shards'] }],
    },
    {
      ...skill, weaponRequirements: [{ name: 'Weapon', values: ['Quarterstaff'] }],
      supportGemRequirements: [{ name: 'Dex', values: ['25'], displayMode: 1 }],
      socketedItems: [{ ...supports[1], socket: 2 }, { ...supports[0], socket: 0 }],
    },
    charm,
  ],
  jewels: [{ ...jewel, corrupted: true, explicitMods: ['[mutated] ' + mutation] }],
}

// Older Members data merged socket effects with enchantments and sorted the supports by name.
const historical = {
  ...build, id: 'daily-build', snapshot_date: '2026-12-10', visibility: 'group_only',
  gear: [
    { ...weapon, id: 'staff', enchantMods: [...runeMods, ...bondedMods] },
    { ...skill, id: 'skill', socketedItems: [supports[1], supports[0]] },
    { ...charm, id: 'charm', utilityMods: undefined },
  ],
  jewels: [{ ...jewel, id: 'emerald', corrupted: true, explicitMods: [mutation] }],
  raw_character: {
    equipment: [
      {
        id: 'staff', sockets, socketedItems: augments, runeMods, bondedMods, sanctified: true,
        properties: [{ name: 'Physical Damage', values: [['105-181', 1]] }],
        explicitMods: [
          { description: weapon.explicitMods[0], flags: { fractured: true } },
          { description: weapon.explicitMods[1], flags: { desecrated: true } },
        ],
        grantedSkills: [{ name: 'Grants Skill', values: [['Level 15 Freezing Shards', 0]] }],
      },
      { id: 'charm', utilityMods: charm.utilityMods },
    ],
    skills: [{
      id: 'skill', gemSockets: ['W', 'W', 'W'],
      weaponRequirements: [{ name: 'Weapon', values: [['Quarterstaff', 0]] }],
      supportGemRequirements: [{ name: 'Dex', values: [['25', 0]], displayMode: 1 }],
      socketedItems: [
        { ...supports[0], socket: 0 },
        { typeLine: 'Blind', socketedIcon: supports[1].icon, socket: 2, support: true, properties: [
          { name: 'Level', values: [['18', 0]] }, { name: 'Quality', values: [['+15%', 1]] },
        ] },
      ],
    }],
    jewels: [{ id: 'emerald', explicitMods: [{ description: mutation, flags: { mutated: true } }] }],
  },
}

for (const visibility of ['public', 'group_only'] as const) {
  test(`${visibility} PoE2 builds separate equipment sockets, skill supports and jewel modifiers`, async ({ page }, testInfo) => {
    const mobile = testInfo.project.name === 'chromium-mobile'
    await page.setViewportSize(mobile ? { width: 320, height: 844 } : { width: 1440, height: 900 })
    await mockApp(page, visibility === 'public' ? 'guest' : 'poe1')
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('https://web.poecdn.com/gen/image/fixture/*', route => {
      if (route.request().url().endsWith('/support.png')) return route.abort('failed')
      const color = route.request().url().endsWith('/core.png') ? '#a4e7de' : '#e5c27e'
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${color}" d="M12 1 21 9 12 23 3 9Z"/><path fill="#543421" d="M12 4 17 10 12 18 7 10Z"/></svg>`,
      })
    })

    if (visibility === 'public') {
      await page.route('**/rest/v1/rpc/get_public_character_detail_preview', route => route.fulfill({ json: [projected] }))
      await page.goto(`/preview/search/characters/${profileId}`)
      await expect(page.getByRole('heading', { name: build.character_name })).toBeVisible()
    } else {
      await page.route('**/rest/v1/characters?*', route => route.fulfill({ json: [{
        id: characterId, user_id: userId, name: build.character_name, class: build.class,
        level: build.level, group_id: poe2GroupId, league: build.league, is_active: true,
      }] }))
      await page.route('**/rest/v1/character_profile_snapshots?*', route => route.fulfill({
        json: [{ ...build, visibility, gear: [], jewels: [] }],
      }))
      await page.route('**/rest/v1/character_profile_daily_snapshots?*', route => route.fulfill({
        json: new URL(route.request().url()).searchParams.has('id') ? historical : [historical],
      }))
      await page.goto('/dashboard/members')
      await page.getByRole('button', { name: /switch group/i }).click()
      await page.getByRole('menuitemradio', { name: 'PoE2 Fixture Party' }).click()
      await expect(page.getByText('Viewing 2026-12-10 UTC')).toBeVisible()
    }

    await expect(page.getByText('Weapon set 2 · 1 passive')).toBeVisible()
    const dialog = page.getByRole('dialog')
    const rows = dialog.getByRole('listitem')
    async function captureAndClose(name: string) {
      const close = dialog.getByRole('button', { name: 'Close' })
      await expect(close).toBeInViewport({ ratio: 0.99 })
      expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      await page.screenshot({ path: testInfo.outputPath(name + '.png'), animations: 'disabled' })
      await close.click()
      await expect(dialog).toHaveCount(0)
    }

    const staff = page.getByRole('button', { name: 'Main Hand: Fate Branch' })
    if (mobile) {
      await staff.tap()
    } else {
      await staff.hover()
      await expect(page.getByRole('tooltip').filter({ hasText: weapon.name })).toContainText('Iron Rune')
      await staff.press('Enter')
    }
    await expect(dialog).toHaveAccessibleName(weapon.name)
    await expect(dialog.getByText('105-181')).toHaveCSS('color', 'rgb(136, 136, 255)')
    await expect(dialog).toContainText('Level 15 Freezing Shards')
    await expect(dialog.getByText(weapon.explicitMods[0])).toHaveCSS('color', 'rgb(162, 145, 98)')
    await expect(dialog.getByText(weapon.explicitMods[1])).toHaveCSS('color', 'rgb(136, 136, 255)')
    await expect(dialog.locator('[data-section="desecrated"]')).toContainText(weapon.explicitMods[1])
    await expect(dialog.getByText(weapon.craftedMods[0])).toHaveCSS('color', 'rgb(180, 180, 255)')
    await expect(dialog.getByText('Sanctified')).toHaveCSS('color', 'rgb(162, 145, 98)')
    await expect(dialog.getByText(runeMods[0], { exact: true })).toHaveAttribute('data-mod', 'rune')
    await expect(dialog.getByText(runeMods[0])).toHaveCSS('color', 'rgb(180, 180, 255)')
    await expect(dialog.getByText(bondedMods[0], { exact: true })).toHaveAttribute('data-mod', 'bonded')
    await expect(rows).toHaveText(['Iron Rune', 'Empty socket', 'Soul Core of Azcapa', 'Primal Talisman'])
    await expect(rows.locator('img')).toHaveCount(3)
    await expect(dialog.locator('[title="Unknown"]')).toHaveCount(0)
    await captureAndClose('equipment')

    const trigger = page.getByRole('button', { name: skill.typeLine })
    const art = trigger.locator('img')
    await expect(art).toHaveAttribute('src', 'https://web.poecdn.com/gen/image/fixture/skill.png')
    await expect.poll(() => art.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
    await trigger.click()
    await expect(dialog.locator('[data-rarity="gem"]')).toBeVisible()
    await expect(dialog.getByText('Supports', { exact: true })).toBeVisible()
    await expect(dialog).toContainText('Quarterstaff')
    await expect(dialog).toContainText('25 Dex')
    await expect(rows).toHaveText(['Martial Tempo', 'Empty support socket', /Blind.*Level 18.*\+15% Quality/])
    await expect(rows.last()).toHaveAttribute('data-position', '2')
    await expect(rows.last().locator('img')).toHaveAttribute('src', /blind\.png$/)
    await expect(dialog.locator('img[src$="support.png"], [title="W"]')).toHaveCount(0)
    await expect(rows.first().locator('[aria-hidden="true"]').first()).toBeVisible()
    await captureAndClose('supports')

    await page.getByRole('button', { name: 'Jewel: Storm Splinter' }).click()
    await expect(dialog.getByText(mutation, { exact: true })).toHaveCSS('color', 'rgb(173, 51, 64)')
    await expect(dialog.getByText('Corrupted')).toHaveCSS('color', 'rgb(210, 0, 0)')
    await captureAndClose('jewel')

    await page.getByRole('button', { name: 'Charm 1: Thawing Charm' }).click()
    await expect(dialog.getByText(charm.utilityMods[0])).toBeVisible()
    await captureAndClose('charm')
    expect(errors).toEqual([])
  })
}

test('Directory history shows older PoE2 supports without inventing their positions', async ({ page }) => {
  await mockApp(page, 'guest')
  const day = { ...build, id: 'public-day', snapshot_date: '2026-12-10', jewels: [],
    gear: [{ ...skill, socketedItems: supports }],
  }
  await page.route('**/rest/v1/rpc/get_public_character_detail_preview', route => route.fulfill({ json: [projected] }))
  await page.route('**/rest/v1/rpc/get_public_character_daily_snapshot_summaries_preview', route => route.fulfill({ json: [day] }))
  await page.route('**/rest/v1/rpc/get_public_character_daily_snapshot_detail_preview', route => route.fulfill({ json: [day] }))
  await page.goto(`/preview/search/characters/${profileId}`)
  await page.getByRole('button', { name: /Snapshot day/i }).click()
  await page.getByRole('option', { name: '2026-12-10 UTC' }).click()
  await expect(page.getByText('Viewing 2026-12-10 UTC')).toBeVisible()
  await page.getByRole('button', { name: skill.typeLine }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('listitem')).toHaveText(['Martial Tempo', /Blind/, 'Empty support socket'])
  await expect(dialog.locator('[data-position], [title="W"]')).toHaveCount(0)
})
