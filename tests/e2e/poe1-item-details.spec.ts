import type { Locator } from '@playwright/test'
import type { CharacterProfileItem } from '../../src/lib/character-profile'
import { expect, groupId, test, userId } from './fixture'
import { mockApp, profileId } from './ui-data'

const blue = 'rgb(136, 136, 255)'
const lavender = 'rgb(180, 180, 255)'
const shield: CharacterProfileItem = {
  id: 'shield', slot: 'Offhand', name: 'Glyph Charm', typeLine: 'Thorium Spirit Shield',
  baseType: 'Thorium Spirit Shield', icon: null, rarity: 'Rare', frameType: 2, itemLevel: 83,
  identified: true, corrupted: false, fractured: false, synthesised: false, veiled: false,
  influences: [], note: null, width: 2, height: 2, sockets: [], socketedItems: [],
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
const character = {
  id: '70000000-0000-0000-0000-000000000001', name: 'Moonveil', class: 'Witch', level: 91,
  user_id: userId, group_id: groupId, league: 'Covens', ascendancy_class: 1, is_active: true,
}
const profile = {
  ...character, id: profileId, character_id: character.id, character_name: character.name,
  group_game: 'poe1', last_synced_at: '2026-11-18T00:00:00Z', visibility: 'group_only',
  gear: [shield], inventory: [], jewels: [], atlas_tree: { url: null, hashes: [], league: 'Covens' },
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

test('Members uses the selected PoE1 snapshot for item colors and requirements', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'chromium-mobile'
  await page.setViewportSize(mobile ? { width: 320, height: 844 } : { width: 1440, height: 900 })
  await mockApp(page, 'poe1')
  const snapshot = {
    ...profile, id: 'daily-shield', snapshot_date: '2026-11-18',
    raw_character: { equipment: [{ id: shield.id, properties: [
      { name: 'Chance to Block', values: [['25%', 0]] }, { name: 'Energy Shield', values: [['77', 1]] },
    ] }] },
  }
  await page.route('**/rest/v1/characters?*', route => route.fulfill({ json: [character] }))
  await page.route('**/rest/v1/character_profile_snapshots?*', route => route.fulfill({ json: [profile] }))
  await page.route('**/rest/v1/character_profile_daily_snapshots?*', route => route.fulfill({
    json: new URL(route.request().url()).searchParams.has('id') ? snapshot : [snapshot],
  }))
  await page.goto('/dashboard/members')
  await expect(page.getByText('Viewing 2026-11-18 UTC')).toBeVisible()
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
  await mockApp(page, 'guest')
  const crafted = '+30% to Cold Resistance'
  const fractured = '+95 to maximum Life'
  const rawItem = {
    id: shield.id, explicitMods: [
      { description: fractured, flags: { fractured: true } },
      ...shield.explicitMods.map(description => ({ description })),
      { description: crafted, flags: { crafted: true } },
    ],
  }
  const jewel = {
    ...shield, id: null, slot: 'Jewel', name: 'Dusk Spark', typeLine: 'Cobalt Jewel',
    baseType: 'Cobalt Jewel', width: 1, height: 1, properties: [], requirements: [],
    corrupted: true, modifiers: [
      '[implicit] Corrupted Blood cannot be inflicted on you', '[fractured] 7% increased maximum Life',
      '12% increased Spell Damage', '+12% to Cold Resistance [crafted]', '[corrupted]',
    ], explicitMods: [],
  }
  await page.route('**/rest/v1/rpc/get_public_character_detail_preview', route => route.fulfill({
    json: [{
      ...profile, visibility: 'public', jewels: [jewel], raw_character: { items: [rawItem] },
      gear: [{
        ...shield, craftedMods: [crafted], fracturedMods: [fractured],
        enchantMods: ['Adds 1 to 5 Lightning Damage to Spells per 100 Maximum Mana'],
        sockets: ['B', 'B', 'B'].map(color => ({ color, group: 0 })),
        socketedItems: ['Arc', 'Spell Echo Support', 'Lightning Penetration Support'].map((typeLine, i) => ({
          typeLine, name: '', support: i > 0, level: 20, quality: '+20%', icon: null,
        })),
      }],
    }],
  }))
  await page.goto(`/preview/search/characters/${profileId}`)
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
