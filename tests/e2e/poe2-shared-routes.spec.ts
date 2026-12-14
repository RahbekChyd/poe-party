import { expect, test, userId } from './fixture'
import { mockApp, poe2GroupId, profileId, serviceId, strategyId } from './ui-data'

const portraitExport = 'https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/73854d1d3484e99dac5a4f82f3b6e0ab9ee45c18/assets'

test('PoE2 map services use general map pricing and save to the PoE2 workspace', async ({ page }) => {
  await mockApp(page, 'poe1')
  let createdService: Record<string, unknown> | null = null
  await page.route('**/rest/v1/services?*', (route) => {
    if (route.request().method() === 'POST') {
      createdService = route.request().postDataJSON()
      return route.fulfill({ json: { ...createdService, id: serviceId, is_active: true } })
    }
    if (createdService && new URL(route.request().url()).searchParams.has('id')) {
      return route.fulfill({ json: { ...createdService, id: serviceId, is_active: true } })
    }
    return route.fallback()
  })

  await page.goto('/dashboard/services')
  await page.getByRole('button', { name: /switch group/i }).click()
  await page.getByRole('menuitemradio', { name: 'PoE2 Fixture Party' }).click()
  await page.getByRole('button', { name: 'New service' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: /5-Way Host/i })).toHaveCount(0)
  await dialog.getByRole('button', { name: /Map Carry/ }).click()
  await dialog.getByRole('textbox', { name: 'Title' }).fill('Waystone clearing')
  await dialog.getByRole('textbox', { name: 'PoE IGN' }).fill('WaystoneGuide')
  await dialog.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(dialog.getByText('Map pricing')).toBeVisible()
  await expect(dialog.getByText('Void pricing', { exact: true })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /variant/i })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Waystone clearing' })).toBeVisible()
  expect(createdService).toMatchObject({
    group_id: poe2GroupId,
    service_type: 'map_carry',
    details: { service_type: 'map_carry', variant: 'general' },
  })
})

test('PoE2 public services retain Divine pricing when currency artwork fails', async ({ page }) => {
  await mockApp(page, 'poe1')
  await page.route('**/rest/v1/rpc/list_public_services', (route) => {
    if (route.request().postDataJSON().p_viewer_group_id !== poe2GroupId) return route.fallback()
    return route.fulfill({ json: [{
      id: serviceId, group_id: poe2GroupId, group_name: 'PoE2 Party', group_game: 'poe2',
      group_league: 'Standard', title: 'PoE2 map carry', service_type: 'map_carry',
      details: { variant: 'general', price_non_void_min_divine: 3, price_non_void_max_divine: 5 },
      poe_ign: 'WaystoneGuide', availability: 'available',
    }] })
  })
  let artworkRequested = false
  await page.route('https://web.poecdn.com/gen/image/**/CurrencyModValues.png', (route) => {
    artworkRequested = true
    return route.abort()
  })

  await page.goto('/dashboard/services?tab=public')
  await page.getByRole('button', { name: /switch group/i }).click()
  await page.getByRole('menuitemradio', { name: 'PoE2 Fixture Party' }).click()
  await expect(page.getByRole('heading', { name: 'PoE2 map carry' })).toBeVisible()
  await expect(page.getByText(/^Price: 3/)).toBeVisible()
  const currency = page.getByRole('img', { name: 'Divine Orb' })
  await expect(currency.getByText('div')).toBeVisible()
  expect(artworkRequested).toBe(true)
})

test('PoE2 Members load base-class portraits and resolve synced ascendancy IDs', async ({ page }) => {
  await mockApp(page, 'poe1')
  const warriorId = '10000000-0000-0000-0000-000000000002'
  const members = [
    { role: 'admin', user: { id: userId, display_name: 'Ash Player' } },
    { role: 'viewer', user: { id: warriorId, display_name: 'Stone Player' } },
  ]
  const baseCharacter = { group_id: poe2GroupId, level: 81, is_active: true, league: 'Fixture League 2', ascendancy_class: null }
  await page.route('**/rest/v1/group_members?*', (route) => {
    const query = new URL(route.request().url()).searchParams
    if (query.get('group_id') !== `eq.${poe2GroupId}` || !query.get('select')?.includes('user:users')) return route.fallback()
    return route.fulfill({ json: members })
  })
  await page.route('**/rest/v1/characters?*', (route) => {
    if (new URL(route.request().url()).searchParams.get('group_id') !== `eq.${poe2GroupId}`) return route.fallback()
    return route.fulfill({ json: [
      { ...baseCharacter, id: '70000000-0000-0000-0000-000000000001', user_id: userId, class: 'Ranger1', name: 'Ash Exile' },
      { ...baseCharacter, id: '70000000-0000-0000-0000-000000000002', user_id: warriorId, class: 'Warrior', name: 'Stone Exile' },
    ] })
  })

  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/dashboard/members')
  await page.getByRole('button', { name: /switch group/i }).click()
  await page.getByRole('menuitemradio', { name: 'PoE2 Fixture Party' }).click()
  const roster = page.getByRole('list', { name: 'Party roster' })
  for (const [label, sheet] of [['Deadeye', 'ranger'], ['Warrior', 'warrior']]) {
    const artwork = roster.getByRole('img', { name: label, exact: true })
    await artwork.scrollIntoViewIfNeeded()
    await expect(artwork).toHaveAttribute('src', `${portraitExport}/background-${sheet}.webp`)
    await expect(artwork).toHaveAttribute('loading', 'lazy')
    await expect.poll(() => artwork.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
    await expect(roster.getByText(label, { exact: true })).toBeVisible()
  }
  await expect(roster.getByText('Ranger', { exact: true })).toBeVisible()
  await expect(roster.getByText('Ranger1', { exact: true })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('PoE2 Directory renders the game-specific ascendancy and keeps labels when artwork fails', async ({ page }) => {
  await mockApp(page)
  const brokenProfileId = '30000000-0000-0000-0000-000000000002'
  await page.route('**/rest/v1/rpc/get_public_group_detail_preview', (route) => route.fulfill({
    json: [{ group_id: poe2GroupId, group_name: 'PoE2 Party', game: 'poe2', league: 'Standard', public_character_count: 2 }],
  }))
  await page.route('**/rest/v1/rpc/list_public_group_characters_preview', (route) => route.fulfill({
    json: [
      { profile_id: profileId, owner_name: 'Player', character_name: 'PoE2 Ranger', class: 'Ranger', ascendancy_class: 3, level: 81 },
      { profile_id: brokenProfileId, owner_name: 'Teammate', character_name: 'PoE2 Witch', class: 'Witch', ascendancy_class: 1, level: 81 },
    ],
  }))
  let witchArtworkRequested = false
  await page.route(`${portraitExport}/background-witch.webp`, (route) => {
    witchArtworkRequested = true
    return route.abort()
  })

  await page.goto(`/preview/search/groups/${poe2GroupId}`)
  const ranger = page.getByRole('button', { name: 'View PoE2 Ranger' })
  const pathfinderArtwork = ranger.getByRole('img', { name: 'Pathfinder' })
  await expect(pathfinderArtwork).toHaveAttribute('src', `${portraitExport}/background-ranger.webp`)
  await expect.poll(() => pathfinderArtwork.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
  await expect(ranger.getByText('Pathfinder', { exact: true }).first()).toBeVisible()

  const witch = page.getByRole('button', { name: 'View PoE2 Witch' })
  await witch.scrollIntoViewIfNeeded()
  await expect.poll(() => witchArtworkRequested).toBe(true)
  await expect(witch.getByRole('img')).toHaveCount(0)
  await expect(witch.getByText('Witch', { exact: true }).first()).toBeVisible()
  await expect(witch.getByText('Infernalist', { exact: true }).first()).toBeVisible()
  await expect(witch.getByText('IN', { exact: true })).toBeVisible()
})

test('public PoE2 strategy details omit stash benchmarks and PoE1 map setup', async ({ page }) => {
  await mockApp(page)
  await page.route('**/rest/v1/rpc/get_public_strategy_preview', (route) => route.fulfill({
    json: [{
      id: strategyId, group_id: poe2GroupId, group_name: 'PoE2 Party', group_game: 'poe2',
      group_league: 'Standard', name: 'Waystone strategy', description: 'Shared route notes',
      benchmark_chaos_per_hour: 50, benchmark_sample_count: 3, map_cost: 11,
      map_trade_link: 'https://www.pathofexile.com/trade/search/Standard',
    }],
  }))

  await page.goto(`/preview/strategies/${strategyId}`)
  await expect(page.getByRole('heading', { name: 'Waystone strategy' })).toBeVisible()
  await expect(page.getByText('Shared route notes')).toBeVisible()
  await expect(page.getByText(/benchmark|\/map|\/hr/)).toHaveCount(0)
  await expect(page.getByRole('link', { name: /trade/i })).toHaveCount(0)
})
