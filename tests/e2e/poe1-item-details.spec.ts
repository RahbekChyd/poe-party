import type { Locator, Page } from '@playwright/test'
import type { CharacterProfileItem } from '../../src/lib/character-profile'
import { expect, groupId, test, userId } from './fixture'
import { mockApp, profileId } from './ui-data'

const blue = 'rgb(136, 136, 255)'
const lavender = 'rgb(180, 180, 255)'
const publicShield = {
  slot: 'Offhand', name: 'Glyph Charm', typeLine: 'Thorium Spirit Shield',
  baseType: 'Thorium Spirit Shield', icon: null, rarity: 'Rare', frameType: 2, itemLevel: 83,
  identified: true, corrupted: false, fractured: false, synthesised: false, veiled: false,
  influences: [], width: 2, height: 2, sockets: [], socketedItems: [],
  properties: [{ name: 'Chance to Block', values: ['25%'] }, { name: 'Energy Shield', values: ['77'] }],
  requirements: [
    { name: 'Level', values: ['64'] }, { name: 'Str', values: ['44'] },
    { name: 'Dex', values: ['97'] }, { name: 'Int', values: ['128'] },
  ],
  explicitMods: [
    '+25 to Intelligence', '29% increased Energy Shield', '+20% to Fire Resistance',
    '35% increased Stun and Block Recovery',
  ],
  implicitMods: [], enchantMods: [], fracturedMods: [], craftedMods: [], veiledMods: [], modifiers: [],
}
const shield: CharacterProfileItem = { ...publicShield, id: 'shield', note: null }
const character = {
  id: '70000000-0000-0000-0000-000000000001', name: 'Moonveil', class: 'Witch', level: 91,
  user_id: userId, group_id: groupId, league: 'Covens', ascendancy_class: 1, is_active: true,
}
const profile = {
  ...character, id: profileId, character_id: character.id, character_name: character.name,
  group_game: 'poe1', last_synced_at: '2026-11-18T00:00:00Z', visibility: 'group_only',
  gear: [shield], inventory: [], jewels: [], atlas_tree: { url: null, hashes: [], league: 'Covens' },
}
const publicProfile = {
  id: profileId, group_id: groupId, group_name: 'Fixture Party', group_game: 'poe1', owner_name: 'Fixture Player',
  character_name: character.name, class: character.class, ascendancy_class: 1, level: 91, league: character.league,
  visibility: 'public', last_synced_at: profile.last_synced_at, jewels: [],
  passive_tree: {
    version: '3.30.0', hashes: [101, 102, 103, 104], hashesEx: [], masteryEffects: [], jewelData: [],
    classId: 3, ascendancyId: 1,
  },
  atlas_tree: {},
}

async function checkShield(popup: Locator) {
  await expect(popup).toBeInViewport({ ratio: 0.99 })
  await expect(popup.getByText(shield.typeLine, { exact: true })).toHaveCSS('color', 'rgb(255, 255, 119)')
  await expect(popup.getByText('25%', { exact: true })).toHaveCSS('color', 'rgb(255, 255, 255)')
  await expect(popup.getByText('77', { exact: true })).toHaveCSS('color', blue)
  await expect(popup).toContainText('Requires Level 64, 44 Str, 97 Dex, 128 Int')
  for (const mod of shield.explicitMods) {
    await expect(popup.getByText(mod, { exact: true })).toHaveCSS('color', blue)
  }
  expect(await popup.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
}

async function openMembersSnapshot(page: Page, snapshot: { gear: unknown[]; inventory?: unknown[]; raw_character: unknown }) {
  await mockApp(page, 'poe1')
  const day = { ...profile, id: 'daily-shield', snapshot_date: '2026-11-18', ...snapshot }
  await page.route('**/rest/v1/characters?*', route => route.fulfill({ json: [character] }))
  await page.route('**/rest/v1/character_profile_snapshots?*', route => route.fulfill({ json: [profile] }))
  await page.route('**/rest/v1/character_profile_daily_snapshots?*', route => route.fulfill({
    json: new URL(route.request().url()).searchParams.has('id') ? day : [day],
  }))
  await page.goto('/dashboard/members')
  await expect(page.getByText('Viewing 2026-11-18 UTC')).toBeVisible()
}

async function mockDirectoryGear(page: Page, gear: unknown[], jewels: unknown[] = []) {
  await mockApp(page, 'guest')
  await page.route('**/rest/v1/rpc/get_public_character_detail_preview', route => route.fulfill({
    json: [{ ...publicProfile, gear, jewels }],
  }))
}

const directoryPath = `/preview/search/characters/${profileId}`

test('Members uses the selected PoE1 snapshot for item colors and requirements', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'chromium-mobile'
  await page.setViewportSize(mobile ? { width: 320, height: 844 } : { width: 1440, height: 900 })
  await openMembersSnapshot(page, {
    gear: [shield],
    raw_character: { equipment: [{ id: shield.id, properties: [
      { name: 'Chance to Block', values: [['25%', 0]] }, { name: 'Energy Shield', values: [['77', 1]] },
    ] }] },
  })
  const trigger = page.getByRole('button', { name: 'Off Hand: Glyph Charm' })
  if (!mobile) {
    await trigger.hover()
    await checkShield(page.getByRole('tooltip').filter({ hasText: shield.name }))
    await page.screenshot({ path: testInfo.outputPath('glyph-charm-hover.png'), animations: 'disabled' })
    await trigger.press('Enter')
  } else {
    await trigger.tap()
  }
  const dialog = page.getByRole('dialog', { name: shield.name, exact: true })
  await checkShield(dialog)
  await page.screenshot({ path: testInfo.outputPath('glyph-charm.png'), animations: 'disabled' })
  await dialog.getByRole('button', { name: /close/i }).click()
  await expect(dialog).toHaveCount(0)
})

test('Directory distinguishes structured PoE1 equipment modifiers and legacy jewel tags', async ({ page }, testInfo) => {
  const crafted = '+30% to Cold Resistance'
  const fractured = '+95 to maximum Life'
  const jewel = {
    ...publicShield, slot: 'Jewel', name: 'Dusk Spark', typeLine: 'Cobalt Jewel',
    baseType: 'Cobalt Jewel', width: 1, height: 1, properties: [], requirements: [],
    corrupted: true, modifiers: [
      '[implicit] Corrupted Blood cannot be inflicted on you', '[fractured] 7% increased maximum Life',
      '12% increased Spell Damage', '+12% to Cold Resistance [crafted]', '[corrupted]',
    ], explicitMods: [],
  }
  await mockDirectoryGear(page, [{
    ...publicShield, fractured: true,
    explicitMods: [fractured, ...publicShield.explicitMods, crafted],
    explicitModFlags: [{ fractured: true }, ...publicShield.explicitMods.map(() => ({})), { crafted: true }],
    enchantMods: ['Adds 1 to 5 Lightning Damage to Spells per 100 Maximum Mana'],
    sockets: ['B', 'B', 'B'].map(color => ({ color, group: 0 })),
    socketedItems: ['Arc', 'Spell Echo Support', 'Lightning Penetration Support'].map((typeLine, socket) => ({
      typeLine, name: '', socket, support: socket > 0, level: 20, quality: '+20%', icon: null,
    })),
  }], [jewel])
  await page.goto(directoryPath)
  const trigger = page.getByRole('button', { name: 'Off Hand: Glyph Charm' })
  const viewport = page.viewportSize()!
  const shortViewport = { width: Math.min(viewport.width, 1024), height: 415 }
  if (testInfo.project.name === 'chromium-desktop') {
    await page.setViewportSize(shortViewport)
    await trigger.hover()
    const tooltip = page.getByRole('tooltip').filter({ hasText: shield.name })
    await expect(tooltip.getByText(/full details/i)).toBeInViewport({ ratio: 0.99 })
    await page.screenshot({ path: testInfo.outputPath('mixed-shield-hover.png'), animations: 'disabled' })
  }
  await trigger.click()
  const equipment = page.getByRole('dialog', { name: shield.name, exact: true })
  const sockets = equipment.locator('[title="B"]')
  await expect(sockets).toHaveCount(3)
  await expect(sockets.first()).toHaveCSS('background-color', blue)
  await expect(equipment.locator('[title="B"] + span')).toHaveCount(2)
  await expect(equipment.getByText(fractured, { exact: true })).toHaveCSS('color', 'rgb(162, 145, 98)')
  await expect(equipment.getByText(crafted, { exact: true })).toHaveCSS('color', lavender)
  await expect(equipment.getByText(/Adds 1 to 5 Lightning/)).toHaveCSS('color', lavender)
  await page.setViewportSize(shortViewport)
  const support = equipment.getByText('Lightning Penetration Support 20 (+20%)', { exact: true })
  await support.scrollIntoViewIfNeeded()
  await expect(support).toBeInViewport({ ratio: 0.99 })
  await expect(equipment.getByRole('button', { name: /close/i })).toBeInViewport({ ratio: 0.99 })
  await page.screenshot({ path: testInfo.outputPath('mixed-shield-gems.png'), animations: 'disabled' })
  await page.setViewportSize(viewport)
  await page.screenshot({ path: testInfo.outputPath('mixed-shield.png'), animations: 'disabled' })
  await equipment.getByRole('button', { name: /close/i }).click()
  await expect(equipment).toHaveCount(0)
  await page.getByRole('button', { name: 'Jewel: Dusk Spark' }).click()
  const dialog = page.getByRole('dialog', { name: jewel.name, exact: true })
  await expect(dialog.getByText('Corrupted Blood cannot be inflicted on you', { exact: true })).toHaveCSS('color', blue)
  await expect(dialog.getByText('7% increased maximum Life', { exact: true })).toHaveCSS('color', 'rgb(162, 145, 98)')
  await expect(dialog.getByText('12% increased Spell Damage', { exact: true })).toHaveCSS('color', blue)
  await expect(dialog.getByText('+12% to Cold Resistance', { exact: true })).toHaveCSS('color', lavender)
  await expect(dialog.getByText('Corrupted', { exact: true })).toHaveCSS('color', 'rgb(210, 0, 0)')
  await expect(dialog).not.toContainText('[')
  await page.screenshot({ path: testInfo.outputPath('mixed-mods.png'), animations: 'disabled' })
})

const equipment = {
  ...publicShield, properties: [], explicitMods: [],
}
const staff = {
  ...equipment, slot: 'Weapon', name: 'Rift Singer', typeLine: 'Maelström Staff',
  baseType: 'Maelström Staff', rarity: 'Unique', frameType: 3, corrupted: true,
  sockets: ['W', 'R', 'B'].map(color => ({ color, group: 0 })),
}
const boots = {
  ...equipment, slot: 'Boots', name: 'Dusk Stride', typeLine: 'Sorcerer Boots', baseType: 'Sorcerer Boots',
  sockets: [{ group: 0, color: 'A' }],
}
const properties = [
  { name: 'Warstaff', values: [], valueColors: [] },
  { name: 'Quality', values: ['+20%'], valueColors: [1] },
  { name: 'Physical Damage', values: ['85-159'], valueColors: [1] },
  { name: 'Elemental Damage', values: ['5-17', '1-72'], valueColors: [5, 6] },
  { name: 'Critical Strike Chance', values: ['7.00%'], valueColors: [0] },
  { name: 'Attacks per Second', values: ['1.43'], valueColors: [1] },
]
const staffMods = {
  utilityMods: ['Gain Onslaught on Kill'], scourgeMods: ['-12% to Chaos Resistance'],
  crucibleMods: ['10% increased Cast Speed'], mutated: true, vestigial: true, doubleCorrupted: true,
}
const implicit = '+18% Chance to Block Attack Damage while wielding a Staff'
const explicit = '48% increased Lightning Damage'
const spark = { typeLine: 'Spark', socket: 0, colour: 'I', corrupted: true, builtInSupport: 'Spell Echo', support: false }
const support = { typeLine: 'Arcane Surge Support', socket: 2, support: true }
const eye = { name: 'Ghoul Gaze', typeLine: 'Hypnotic Eye Jewel', socket: 0, abyssJewel: true }
const eyeMods = ['+32 to maximum Life', 'Adds 1 to 21 Lightning Damage to Spells']

// Older summaries lack positions, max gem levels, affix flags and the sixth property.
const staffHistory = {
  gear: [
    {
      ...staff, id: 'staff', properties: properties.slice(0, 5),
      sockets: [{ group: 0, color: 'G' }, ...staff.sockets.slice(1)],
      socketedItems: [support, spark].map(gem => ({ typeLine: gem.typeLine, support: gem.support, level: null })),
    },
    { ...boots, id: 'boots' },
  ],
  raw_character: {
    equipment: [
      {
        id: 'staff', ...staffMods,
        properties: properties.map(({ name, values, valueColors }) => ({
          name, values: values.map((text, index) => [text, valueColors[index]]),
        })),
        implicitMods: [{ description: implicit, flags: { vestigial: true } }],
        explicitMods: [{ description: explicit, flags: { mutated: true } }],
        sockets: [{ group: 0, attr: 'G' }, { group: 0, sColour: 'R' }, { group: 0, sColour: 'B' }],
        socketedItems: [
          { ...spark, properties: [
            { name: 'Level', values: [['20 (Max)', 0]] }, { name: 'Quality', values: [['+20%', 1]] },
          ] },
          { ...support, properties: [{ name: 'Level', values: [['12', 0]] }] },
        ],
      },
      {
        id: 'boots', sockets: [{ group: 0, sColour: 'A' }],
        socketedItems: [{ ...eye, explicitMods: eyeMods.map(description => ({ description })) }],
      },
    ],
  },
}

const publicGear = [
  {
    ...staff, ...staffMods, properties,
    implicitMods: [implicit], implicitModFlags: [{ vestigial: true }],
    explicitMods: [explicit], explicitModFlags: [{ mutated: true }],
    socketedItems: [{ ...spark, level: 20, quality: '+20%' }, { ...support, level: 12 }],
  },
  { ...boots, socketedItems: [{ ...eye, modifiers: eyeMods }] },
]

test('Directory switches PoE1 gear and generated tree links with the public snapshot day', async ({ page }, testInfo) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const summary = {
    id: '80000000-0000-0000-0000-000000000001', character_name: character.name, class: character.class,
    ascendancy_class: 1, level: 76, last_synced_at: '2026-11-17T15:00:00Z',
  }
  const day = {
    ...publicProfile, ...summary, gear: publicGear,
    passive_tree: { ...publicProfile.passive_tree, hashes: [101, 102], alternateAscendancy: 'Oshabi' },
    atlas_tree: { url: null, league: character.league, hashes: [301, 302, 303] },
  }
  await mockDirectoryGear(page, [publicShield])
  await page.route('**/rest/v1/rpc/get_public_character_daily_snapshot_summaries_preview', route => route.fulfill({
    json: [{ ...summary, snapshot_date: '2026-11-17' }],
  }))
  await page.route('**/rest/v1/rpc/get_public_character_daily_snapshot_detail_preview', route => {
    const request = route.request().postDataJSON()
    const matches = request.p_profile_id === profileId && request.p_daily_snapshot_id === day.id
    return route.fulfill({ json: matches ? [day] : [] })
  })
  await page.goto(directoryPath)

  const latest = page.getByRole('button', { name: 'Off Hand: Glyph Charm' })
  const historical = page.getByRole('button', { name: 'Boots: Dusk Stride' })
  const links = page.getByRole('link', { name: 'Open official tree' })
  const picker = page.getByRole('button', { name: /Snapshot day/ })
  const bloodline = page.getByText('Bloodline Oshabi', { exact: true })
  await expect(latest).toBeVisible()
  await expect(bloodline).toHaveCount(0)
  await expect(page.getByText('Level 91', { exact: true })).toBeVisible()
  await expect(page.getByText('4 allocated')).toBeVisible()
  await expect(links).toHaveCount(1)
  const latestTree = await links.first().getAttribute('href')
  await expect(page.getByText('Atlas tree', { exact: true })).toHaveCount(0)

  await picker.click()
  await page.getByRole('option', { name: '2026-11-17 UTC' }).click()
  await expect(page.getByText('Viewing 2026-11-17 UTC')).toBeVisible()
  await expect(historical).toBeVisible()
  await expect(bloodline).toBeVisible()
  await expect(latest).toHaveCount(0)
  await expect(page.getByText('Level 76', { exact: true })).toBeVisible()
  await expect(page.getByText('Level 91', { exact: true })).toHaveCount(0)
  await expect(page.getByText('2 allocated')).toBeVisible()
  await expect(page.getByText('3 allocated')).toBeVisible()
  await expect(links).toHaveCount(2)
  await expect(links.first()).toHaveAttribute('href', /^https:\/\/www\.pathofexile\.com\/fullscreen-passive-skill-tree\/3\.30\.0\/[\w=-]+$/)
  await expect(links.last()).toHaveAttribute('href', /^https:\/\/www\.pathofexile\.com\/fullscreen-atlas-skill-tree\/[\w=-]+$/)
  expect(await links.first().getAttribute('href')).not.toBe(latestTree)
  await historical.click()
  const popup = page.getByRole('dialog', { name: boots.name })
  await expect(popup.locator('[data-kind="abyss"]')).toContainText(eyeMods[0])
  await page.screenshot({ path: testInfo.outputPath('daily-abyss.png'), animations: 'disabled' })
  await popup.getByRole('button', { name: 'Close' }).click()

  await picker.click()
  await page.getByRole('option', { name: 'Latest profile' }).click()
  await expect(latest).toBeVisible()
  await expect(historical).toHaveCount(0)
  await expect(bloodline).toHaveCount(0)
  await expect(page.getByText('Level 76', { exact: true })).toHaveCount(0)
  await expect(links).toHaveCount(1)
  await expect(links).toHaveAttribute('href', latestTree!)
  expect(errors).toEqual([])
})

const flask = {
  ...equipment, slot: 'Flask 3', name: '', typeLine: 'Silver Flask', baseType: 'Silver Flask',
  width: 1, height: 2, rarity: 'Normal', frameType: 0, requirements: [{ name: 'Level', values: ['22'] }],
}
const flaskProperties = [
  { name: 'Lasts {0} Seconds', values: ['6.00'], displayMode: 3 },
  { name: 'Consumes {0} of {1} Charges on use', values: ['40', '60'], displayMode: 3 },
  { name: 'Currently has {0} Charges', values: ['60'], displayMode: 3 },
]

for (const source of ['Members history', 'Directory']) {
  test(`${source} shows PoE1 equipped flask charges and utility in the correct slot`, async ({ page }, testInfo) => {
    if (source === 'Members history') {
      await openMembersSnapshot(page, {
        gear: [shield],
        inventory: [
          { ...flask, id: 'flask', slot: 'Flask' },
          { ...flask, id: 'private', slot: 'MainInventory', typeLine: 'Jade Flask', baseType: 'Jade Flask' },
        ],
        raw_character: {
          equipment: [{
            id: 'flask', inventoryId: 'Flask', x: 2, utilityMods: ['Onslaught'],
            properties: flaskProperties.map(field => ({ ...field, values: field.values.map(value => [value, 0]) })),
          }],
        },
      })
    } else {
      await mockDirectoryGear(page, [publicShield, { ...flask, properties: flaskProperties, utilityMods: ['Onslaught'] }])
      await page.goto(directoryPath)
    }

    const trigger = page.getByRole('button', { name: 'Flask 3: Silver Flask', exact: true })
    await expect(trigger).toBeVisible()
    await expect(page.getByText('Jade Flask')).toHaveCount(0)
    await trigger.click()
    const dialog = page.getByRole('dialog', { name: 'Silver Flask', exact: true })
    await expect(dialog).toContainText('Lasts 6.00 Seconds')
    await expect(dialog).toContainText('Consumes 40 of 60 Charges on use')
    await expect(dialog).toContainText('Currently has 60 Charges')
    await expect(dialog.locator('[data-mod="utility"]')).toHaveText('Onslaught')
    await expect(dialog).toBeInViewport({ ratio: 0.99 })
    await page.screenshot({ path: testInfo.outputPath('silver-flask.png'), animations: 'disabled' })
  })

  test(`${source} shows PoE1 socket positions, imbuements and Abyss jewels`, async ({ page }, testInfo) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => {
      if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) errors.push(message.text())
    })
    const mobile = testInfo.project.name === 'chromium-mobile'
    await page.setViewportSize(mobile ? { width: 320, height: 844 } : { width: 1440, height: 900 })
    if (source === 'Members history') {
      await openMembersSnapshot(page, staffHistory)
    } else {
      await mockDirectoryGear(page, publicGear)
      await page.goto(directoryPath)
    }

    await page.getByRole('button', { name: 'Main Hand: Rift Singer' }).click()
    const dialog = page.getByRole('dialog', { name: staff.name, exact: true })
    await expect(dialog.getByText('1.43', { exact: true })).toHaveCSS('color', blue)
    await expect(dialog.getByText('1-72', { exact: true })).toHaveCSS('color', 'rgb(255, 215, 0)')
    await expect(dialog.getByText(explicit, { exact: true })).toHaveCSS('color', 'rgb(205, 34, 133)')
    await expect(dialog.getByText(implicit, { exact: true })).toHaveAttribute('data-mod', 'vestigial')
    await expect(dialog.locator('[data-mod="utility"]')).toHaveText(staffMods.utilityMods)
    await expect(dialog.locator('[data-mod="scourge"]')).toHaveText(staffMods.scourgeMods)
    await expect(dialog.locator('[data-mod="crucible"]')).toHaveText(staffMods.crucibleMods)
    await expect(dialog.getByText('Double Corrupted', { exact: true })).toHaveCSS('color', 'rgb(210, 0, 0)')
    await expect(dialog.locator('[title="W"]')).toHaveCSS('background-color', 'rgb(245, 245, 245)')
    await expect(dialog.locator('[title="R"]')).toHaveAttribute('data-empty', 'true')
    await expect(dialog.locator('[title="R"]')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(dialog.locator('[title="W"] + span, [title="R"] + span')).toHaveCount(2)
    const rows = dialog.getByRole('listitem')
    await expect(rows).toHaveCount(3)
    await expect(rows.nth(0)).toContainText('Spark 20 (+20%)')
    await expect(rows.nth(0).getByText('Spark 20 (+20%)')).toHaveCSS('color', blue)
    await expect(rows.nth(0)).toContainText('Supported by Level 1 Spell Echo')
    await expect(rows.nth(0).getByText('Corrupted', { exact: true })).toBeVisible()
    await expect(rows.nth(1)).toHaveText('Empty socket')
    await expect(rows.nth(2)).toContainText('Arcane Surge Support 12')
    await expect(rows.nth(2)).toHaveAttribute('data-position', '2')
    await rows.last().scrollIntoViewIfNeeded()
    await expect(rows.last()).toBeInViewport({ ratio: 0.99 })
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.screenshot({ path: testInfo.outputPath('imbued-gem.png'), animations: 'disabled' })
    await dialog.getByRole('button', { name: 'Close' }).click()
    await expect(dialog).toHaveCount(0)

    await page.getByRole('button', { name: 'Boots: Dusk Stride' }).click()
    const footwear = page.getByRole('dialog', { name: boots.name, exact: true })
    await expect(footwear.locator('[title="A"]')).toHaveCSS('background-color', 'rgb(245, 158, 11)')
    const abyss = footwear.locator('[data-kind="abyss"]')
    await expect(abyss).toContainText(eye.name)
    await expect(abyss).toContainText(eye.typeLine)
    for (const mod of eyeMods) await expect(abyss).toContainText(mod)
    await expect(abyss).toBeInViewport({ ratio: 0.99 })
    await page.screenshot({ path: testInfo.outputPath('abyss-jewel.png'), animations: 'disabled' })
    expect(errors).toEqual([])
  })
}
