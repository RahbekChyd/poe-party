import type { Page } from '@playwright/test'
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
    classId: null, ascendancyId: null, specialisations: { set2: [456], set3: [789] },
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

async function openProfile(page: Page, profile: { visibility: string; gear: unknown[]; jewels: unknown[] }) {
  const { visibility } = profile
  await mockApp(page, visibility === 'public' ? 'guest' : 'poe1')
  if (visibility === 'public') {
    await page.route('**/rest/v1/rpc/get_public_character_detail_preview', route => route.fulfill({ json: [profile] }))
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
      json: new URL(route.request().url()).searchParams.has('id') ? profile : [profile],
    }))
    await page.goto('/dashboard/members')
    await page.getByRole('button', { name: /switch group/i }).click()
    await page.getByRole('menuitemradio', { name: 'PoE2 Fixture Party' }).click()
    await expect(page.getByText('Viewing 2026-12-10 UTC')).toBeVisible()
  }
}

async function captureAndClose(page: Page, path: string) {
  const dialog = page.getByRole('dialog')
  const close = dialog.getByRole('button', { name: 'Close' })
  await expect(close).toBeInViewport({ ratio: 0.99 })
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.screenshot({ path, animations: 'disabled' })
  await close.click()
  await expect(dialog).toHaveCount(0)
}

for (const visibility of ['public', 'group_only'] as const) {
  test(`${visibility} PoE2 builds separate equipment sockets, skill supports and jewel modifiers`, async ({ page }, testInfo) => {
    const mobile = testInfo.project.name === 'chromium-mobile'
    await page.setViewportSize(mobile ? { width: 320, height: 844 } : { width: 1440, height: 900 })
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

    await openProfile(page, visibility === 'public' ? projected : historical)
    await expect(page.getByText('Weapon set 2 · 1 passive')).toBeVisible()
    await expect(page.getByText('Weapon set 3 · 1 passive')).toBeVisible()
    const dialog = page.getByRole('dialog')
    const rows = dialog.getByRole('listitem')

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
    await expect(dialog.getByRole('heading', { name: 'Bonded effects (conditional)' })).toBeVisible()
    await expect(dialog.getByText(bondedMods[0], { exact: true })).toHaveAttribute('data-mod', 'bonded')
    await expect(rows).toHaveText(['Iron Rune', 'Empty socket', 'Soul Core of Azcapa', 'Primal Talisman'])
    await expect(rows.locator('img')).toHaveCount(3)
    await expect(dialog.locator('[title="Unknown"]')).toHaveCount(0)
    await captureAndClose(page, testInfo.outputPath('equipment.png'))

    const trigger = page.getByRole('button', { name: skill.typeLine })
    const art = trigger.locator('img')
    await expect(art).toHaveAttribute('src', 'https://web.poecdn.com/gen/image/fixture/skill.png')
    await expect.poll(() => art.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
    if (mobile) await trigger.tap()
    else await trigger.click()
    await expect(dialog.locator('[data-rarity="gem"]')).toBeVisible()
    await expect(dialog.getByText('Supports', { exact: true })).toBeVisible()
    await expect(dialog).toContainText('Quarterstaff')
    await expect(dialog).toContainText('25 Dex')
    await expect(rows).toHaveText(['Martial Tempo', 'Empty support socket', /Blind.*Level 18.*\+15% Quality/])
    await expect(rows.last()).toHaveAttribute('data-position', '2')
    await expect(rows.last().locator('img')).toHaveAttribute('src', /blind\.png$/)
    await expect(dialog.locator('img[src$="support.png"], [title="W"]')).toHaveCount(0)
    await expect(rows.first().locator('[aria-hidden="true"]').first()).toBeVisible()
    await captureAndClose(page, testInfo.outputPath('supports.png'))

    await page.getByRole('button', { name: 'Jewel: Storm Splinter' }).click()
    await expect(dialog.getByText(mutation, { exact: true })).toHaveCSS('color', 'rgb(173, 51, 64)')
    await expect(dialog.getByText('Corrupted')).toHaveCSS('color', 'rgb(210, 0, 0)')
    await captureAndClose(page, testInfo.outputPath('jewel.png'))

    await page.getByRole('button', { name: 'Charm 1: Thawing Charm' }).click()
    await expect(dialog.getByText(charm.utilityMods[0])).toBeVisible()
    await captureAndClose(page, testInfo.outputPath('charm.png'))
    expect(errors).toEqual([])
  })
}

const quality = { name: '[Quality]', values: ['+20%'], valueColors: [1] }
const level = { name: 'Level', values: ['61'], valueColors: [0] }
const keywordGear = [
  {
    ...item, slot: 'BodyArmour', name: 'Dusk Mantle', typeLine: 'Expert Waxed Jacket', rarity: 'Rare',
    properties: [quality, { name: '[Evasion|Evasion Rating]', values: ['1630'], valueColors: [1] }],
    requirements: [level, { name: '[Dexterity|Dex]', values: ['113'], valueColors: [0] }],
    runeMods: [
      '36% increased [Armour|Armour], [Evasion|Evasion] and [EnergyShield|Energy Shield]',
      '[ShamanOnlyMods|Bonded]: +40 to maximum Life',
      '[ShamanOnlyMods|Bonded]: +40 to maximum Mana',
    ],
    implicitMods: ['Ignore all [ArmourPenalties|Movement Penalties] from [EquipArmour|Armour]'],
    explicitMods: [
      '+228 to [Evasion] Rating', '72% increased [Evasion|Evasion] Rating', '+126 to maximum Life',
      '+19 to [Dexterity|Dexterity]', '+34% to [Resistances|Cold Resistance]',
      'Gain [Deflect|Deflection Rating] equal to 19% of [Evasion|Evasion Rating]',
    ],
  },
  {
    ...item, slot: 'Weapon', name: 'Gale Barrage', typeLine: 'Expert Dualstring Bow', rarity: 'Rare',
    properties: [
      { name: '[Bow]', values: [], valueColors: [] }, quality,
      { name: '[Physical] Damage', values: ['197-298'], valueColors: [1] },
      { name: 'Cold Damage', values: ['28-36'], valueColors: [5] },
      { name: '[Critical|Critical Hit] Chance', values: ['5.00%'], valueColors: [0] },
      { name: 'Attacks per Second', values: ['1.15'], valueColors: [0] },
    ],
    requirements: [level, { name: '[Dexterity|Dex]', values: ['75'], valueColors: [0] }],
    runeMods: [
      '[Gain] 5% of Damage as Extra Damage of all [ElementalDamage|Elements]',
      'Bow [Attack|Attacks] fire an additional Arrow',
      '[ShamanOnlyMods|Bonded]: 20% increased [Projectile] Speed',
      '[ShamanOnlyMods|Bonded]: 8% chance to gain an additional random [Charges|Charge] when you gain a Charge',
    ],
    implicitMods: ['[Mark|Mark] Skills have +1 to [Limit]'],
    explicitMods: [
      '141% increased [Physical] Damage', '+45 to [Accuracy|Accuracy] Rating',
      '+21% to [CriticalDamageBonus|Critical Damage Bonus]', '30% reduced [Attributes|Attribute] Requirements',
      '15% increased [LightRadius|Light Radius]', 'Adds 23 to 28 [Physical|Physical] Damage',
      'Adds 28 to 36 [Cold|Cold] Damage',
    ],
  },
]

// Match both the Directory projection and the original tuple values in older Members snapshots.
function rawProperty({ values, valueColors, ...field }: typeof quality & { suffix?: string }) {
  return { ...field, values: values.map((text, index) => [text, valueColors[index]]) }
}

const keywordHistory = {
  ...historical, jewels: [],
  gear: keywordGear.map(({ slot, name, typeLine, rarity, runeMods }) => ({
    ...item, id: slot, slot, name, typeLine, rarity, enchantMods: runeMods,
  })),
  raw_character: {
    equipment: keywordGear.map(entry => ({
      ...entry, id: entry.slot, properties: entry.properties.map(rawProperty),
      requirements: entry.requirements.map(rawProperty), explicitMods: entry.explicitMods.map(description => ({ description })),
    })),
  },
}

for (const source of ['Directory', 'Members history']) {
  test(`${source} shows PoE2 keyword labels and separates Bonded effects`, async ({ page }, testInfo) => {
    await openProfile(page, source === 'Directory' ? { ...build, gear: keywordGear, jewels: [] } : keywordHistory)
    const dialog = page.getByRole('dialog')
    const fields = dialog.locator('p:has([data-color])')
    const runes = dialog.locator('[data-mod="rune"]')
    const bonded = dialog.locator('[data-mod="bonded"]')
    const mods = dialog.locator('[data-mod="implicit"], [data-mod="explicit"]')

    await page.getByRole('button', { name: 'Body Armour: Dusk Mantle' }).click()
    await expect(fields).toHaveText(['Quality: +20%', 'Evasion Rating: 1630', 'Requires Level 61, 113 Dex'])
    await expect(runes).toHaveText(['36% increased Armour, Evasion and Energy Shield'])
    await expect(bonded).toHaveText(['+40 to maximum Life', '+40 to maximum Mana'])
    await expect(mods).toHaveText([
      'Ignore all Movement Penalties from Armour', '+228 to Evasion Rating', '72% increased Evasion Rating',
      '+126 to maximum Life', '+19 to Dexterity', '+34% to Cold Resistance',
      'Gain Deflection Rating equal to 19% of Evasion Rating',
    ])
    await expect(dialog).not.toContainText(/[[\]|]/)
    await captureAndClose(page, testInfo.outputPath('body-armour.png'))

    await page.getByRole('button', { name: 'Main Hand: Gale Barrage' }).click()
    await expect(fields).toHaveText([
      'Bow', 'Quality: +20%', 'Physical Damage: 197-298', 'Cold Damage: 28-36',
      'Critical Hit Chance: 5.00%', 'Attacks per Second: 1.15', 'Requires Level 61, 75 Dex',
    ])
    await expect(runes).toHaveText(['Gain 5% of Damage as Extra Damage of all Elements', 'Bow Attacks fire an additional Arrow'])
    await expect(bonded).toHaveText([
      '20% increased Projectile Speed', '8% chance to gain an additional random Charge when you gain a Charge',
    ])
    await expect(mods).toHaveText([
      'Mark Skills have +1 to Limit', '141% increased Physical Damage', '+45 to Accuracy Rating',
      '+21% to Critical Damage Bonus', '30% reduced Attribute Requirements', '15% increased Light Radius',
      'Adds 23 to 28 Physical Damage', 'Adds 28 to 36 Cold Damage',
    ])
    await expect(dialog).not.toContainText(/[[\]|]/)
    await captureAndClose(page, testInfo.outputPath('bow.png'))
  })
}

const frostArrow = {
  ...item, typeLine: 'Frost Arrow', slot: 'Skill', itemLevel: 0, icon: skill.icon,
  properties: [{ name: 'Level', values: ['12'], valueColors: [1] }],
}
const iceStaff = { ...item, slot: 'Weapon', name: 'Rime Branch', typeLine: 'Gelid Staff', rarity: 'Rare' }
const frostSupport = {
  typeLine: 'Frost Infusion', socket: 0, support: true, icon: null,
  supportGemRequirements: [{ name: '+5 [Dexterity|Dex]', values: ['(5)'], valueColors: [0] }],
}
const skillDetail = {
  ...frostArrow,
  sockets: [{ type: 'gem', group: 0, color: null }, { type: 'gem', group: 0, color: null }],
  socketedItems: [frostSupport],
  requirements: [
    { name: 'Level', values: ['48'], valueColors: [0] },
    { name: 'Level', values: ['52'], valueColors: [0], suffix: '(gem)' },
  ],
  weaponRequirements: ['[Bow]', '[Crossbow]'].map(value => ({ name: '', values: [value], valueColors: [0] })),
  skillDescription: 'Fire an arrow that <underline>{[Chill|Chills]} enemies.',
  skillPages: [
    {
      name: 'Impact', properties: [{ name: 'Cost', values: ['8 [Mana]'], valueColors: [0] }],
      stats: ['Deals 24 to 36 [Cold|Cold Damage]'],
    },
    {
      name: 'Ice Burst', description: 'Shatter the arrow on impact.',
      properties: [], stats: ['Fires 3 <underline>{[Projectile|Projectiles]}'],
    },
  ],
}
const grant = { typeLine: 'Freezing Shards', support: false, icon: null }
const staffDetail = {
  ...iceStaff, sockets: [sockets[0]], socketedItems: [grant, { ...augments[0], icon: null }],
  grantedSkills: [{ name: 'Grants Skill', values: ['Level 15 [FreezingShards|Freezing Shards]'], valueColors: [25] }],
}
const jewelDetail = {
  ...jewel, doubleCorrupted: true, corrupted: true, desecratedMods: ['+8% to [Resistances|Cold Resistance]'],
}
const skillHistory = {
  ...historical,
  gear: [{ ...frostArrow, socketedItems: [{ typeLine: frostSupport.typeLine }] }, { ...iceStaff, id: 'staff' }],
  jewels: [{ ...jewel, id: 'emerald' }],
  raw_character: {
    equipment: [{
      id: 'staff', sockets: staffDetail.sockets, grantedSkills: staffDetail.grantedSkills.map(rawProperty),
      socketedItems: [{ ...grant, frameTypeId: 'Gem' }, staffDetail.socketedItems[1]],
    }],
    jewels: [{ ...jewelDetail, id: 'emerald' }],
    skills: [{
      typeLine: frostArrow.typeLine, icon: frostArrow.icon, properties: frostArrow.properties.map(rawProperty),
      gemSockets: ['W', 'W'], secDescrText: skillDetail.skillDescription,
      requirements: skillDetail.requirements.map(rawProperty),
      weaponRequirements: skillDetail.weaponRequirements.map(rawProperty),
      socketedItems: [{ ...frostSupport, supportGemRequirements: frostSupport.supportGemRequirements.map(rawProperty) }],
      gemTabs: [{ name: 'Arrow', pages: skillDetail.skillPages.map(({ name, properties, ...rest }) => ({
        ...rest, skillName: name, properties: properties.map(rawProperty),
      })) }],
    }],
  },
}

for (const source of ['Directory', 'Members history']) {
  test(`${source} shows skill pages, nested requirements and granted skills`, async ({ page }, testInfo) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => {
      if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) errors.push(message.text())
    })
    await openProfile(page, source === 'Directory'
      ? { ...build, gear: [skillDetail, staffDetail], jewels: [jewelDetail] }
      : skillHistory)
    const dialog = page.getByRole('dialog')
    await page.getByRole('button', { name: frostArrow.typeLine }).click()
    await expect(dialog).toContainText('Requires Level 48, Level 52 (gem)')
    await expect(dialog).toContainText('Requires Bow or Crossbow')
    await expect(dialog).toContainText('Fire an arrow that Chills enemies.')
    const supportRows = dialog.getByRole('listitem')
    await expect(supportRows).toHaveText([/Frost Infusion/, 'Empty support socket'])
    await expect(supportRows.first()).toContainText('Requires +5 Dex (5)')
    await expect(dialog.locator('.poe-item__skill-page h3')).toHaveText(['Impact', 'Ice Burst'])
    await expect(dialog).toContainText('Cost: 8 Mana')
    await expect(dialog).toContainText('Shatter the arrow on impact.')
    await expect(dialog.locator('.poe-item__skill-stat')).toHaveText(['Deals 24 to 36 Cold Damage', 'Fires 3 Projectiles'])
    await expect(dialog).not.toContainText(/[[\]|{}<>]|Item Level/)
    await captureAndClose(page, testInfo.outputPath('skill-pages.png'))

    await page.getByRole('button', { name: 'Main Hand: Rime Branch' }).click()
    await expect(dialog.getByText('Level 15 Freezing Shards')).toHaveCSS('color', 'rgb(27, 162, 155)')
    await expect(dialog.getByRole('listitem')).toHaveText(['Iron Rune'])
    await captureAndClose(page, testInfo.outputPath('granted-skill.png'))

    await page.getByRole('button', { name: 'Jewel: Storm Splinter' }).click()
    await expect(dialog.locator('[data-mod="desecrated"]')).toHaveText('+8% to Cold Resistance')
    await expect(dialog.locator('[data-mod="corrupted"]')).toHaveText('Double Corrupted')
    await captureAndClose(page, testInfo.outputPath('desecrated-jewel.png'))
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
