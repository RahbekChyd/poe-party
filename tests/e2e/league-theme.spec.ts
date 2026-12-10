import type { CharacterProfileItem } from '../../src/lib/character-profile'
import { expect, groupId, test, userId } from './fixture'
import { groupName, mockApp, profileId, standardWorkspace } from './ui-data'

const canvasColor = 'rgb(8, 8, 9)'
const actionColor = 'rgb(215, 173, 96)'
const overlayColor = 'rgb(29, 30, 33)'

test('workspaces share the same colors through menus and sign-out', async ({ page }, testInfo) => {
  const savedPreference = JSON.stringify({ state: { theme: 'light' }, version: 0 })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.addInitScript((preference) => {
    if (localStorage.getItem('theme') === null) localStorage.setItem('theme', preference)
  }, savedPreference)
  await mockApp(page, 'poe1', [standardWorkspace], { profileTheme: 'light' })
  const profileRequests: string[] = []
  const seasonalRequests: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname === '/rest/v1/users') profileRequests.push(request.method() + ' ' + url.search)
    if (/\/covens-[^/]+\.webp$/i.test(url.pathname)) seasonalRequests.push(url.pathname)
  })
  await page.route('**/auth/v1/logout*', (route) => route.fulfill({ status: 204 }))
  await page.goto('/dashboard')
  const root = page.locator('html')
  const main = page.getByRole('main')
  const masthead = page.locator('.workspace-masthead')
  const mastheadImage = () => masthead.evaluate((element) => getComputedStyle(element, '::before').backgroundImage)
  const switcher = page.getByRole('button', { name: /switch group/i })
  const menu = page.getByRole('menu', { name: /switch group/i })
  const popover = page.locator('.dropdown__popover').filter({ has: menu })
  const primary = page.getByRole('link', { name: 'Browse strategies' })
  await expect(root).not.toHaveAttribute('data-league-theme')
  await expect(root).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('body')).toHaveCSS('background-color', canvasColor)
  await expect(main).toHaveCSS('background-image', 'none')
  await expect.poll(mastheadImage).toBe('none')
  const title = page.getByRole('heading', { name: 'Today', exact: true, level: 1 })
  await expect(title).toHaveCSS('font-family', /system-ui/)
  if (testInfo.project.name === 'chromium-desktop') {
    await expect(page.getByRole('link', { name: 'PoE Party dashboard' })).toHaveCSS('font-family', /Cinzel/)
  }
  await expect.poll(() => page.evaluate(async () => (await document.fonts.load('500 32px Cinzel')).length))
    .toBeGreaterThan(0)
  await expect(primary).toHaveCSS('background-color', actionColor)
  await expect(page.getByRole('button', { name: 'Toggle theme' })).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('workspace.png'), animations: 'disabled' })

  for (const group of ['Standard Fixture Party', 'PoE2 Fixture Party', groupName]) {
    await switcher.click()
    await expect(popover).toHaveCSS('background-color', overlayColor)
    await menu.getByRole('menuitemradio', { name: group }).click()
    await expect(menu).not.toBeVisible()
    await expect(switcher).toContainText(group)
    await expect(root).not.toHaveAttribute('data-league-theme')
    await expect.poll(mastheadImage).toBe('none')
    await expect(primary).toHaveCSS('background-color', actionColor)
  }

  await switcher.press('ArrowDown')
  await expect(popover).toHaveCSS('background-color', overlayColor)
  await expect(menu.getByRole('menuitemradio').first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).not.toBeVisible()
  await expect(switcher).toBeFocused()
  await expect(root).toHaveAttribute('data-theme', 'dark')
  expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe(savedPreference)
  expect(profileRequests.length).toBeGreaterThan(0)
  expect(profileRequests.every((request) => request.startsWith('GET ') && !request.includes('theme'))).toBe(true)

  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Connect to PoE Party' })).toBeVisible()
  await expect(root).not.toHaveAttribute('data-league-theme')
  await expect(root).toHaveAttribute('data-theme', 'dark')
  expect(seasonalRequests).toEqual([])
})

test('the sample labels Covens and shares its palette with live public tools', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/preview/economy')
  const root = page.locator('html')
  await expect(root).not.toHaveAttribute('data-league-theme')
  await expect(page.locator('body')).toHaveCSS('background-color', canvasColor)
  await expect(page.getByText('Covens of Umbra', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Toggle theme' })).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('sample.png'), animations: 'disabled' })

  if (testInfo.project.name === 'chromium-mobile') {
    const explore = page.getByRole('button', { name: 'Open explore menu' })
    await explore.tap()
    await page.getByRole('navigation', { name: 'Explore PoE Party on mobile' })
      .getByRole('link', { name: 'Analysis' }).tap()
  } else {
    await page.getByRole('navigation', { name: 'Workspace sample', exact: true })
      .getByRole('link', { name: 'Analysis', exact: true }).press('Enter')
  }
  await expect(page).toHaveURL(/\/preview\/analysis\/?$/)
  await expect(root).not.toHaveAttribute('data-league-theme')
  await expect(page.locator('body')).toHaveCSS('background-color', canvasColor)
  await expect(root).toHaveAttribute('data-theme', 'dark')

  await page.getByRole('link', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Connect to PoE Party' })).toBeVisible()
  await expect(root).not.toHaveAttribute('data-league-theme')
  await expect(root).toHaveAttribute('data-theme', 'dark')
})

test('entry routes keep a CSS scene and first actions visible without decorative image requests', async ({ page }, testInfo) => {
  const isMobile = testInfo.project.name === 'chromium-mobile'
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  const decorationRequests: string[] = []
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (request.resourceType() === 'image' && !/\/poe-party-logo(?:-[\w-]+)?\.png$/i.test(pathname)) {
      decorationRequests.push(pathname)
    }
  })
  await page.goto('/')
  const root = page.locator('html')
  const scene = page.locator('.entry-scene')
  await expect(root).not.toHaveAttribute('data-league-theme')
  await expect(root).toHaveAttribute('data-theme', 'dark')
  await expect(scene).toBeVisible()
  await expect(scene).toHaveAttribute('aria-hidden', 'true')
  await expect(page.getByText('Covens of Umbra', { exact: true })).toHaveCount(0)
  await expect(page.getByTestId('home-hero-sample-cta')).toBeInViewport()
  await page.screenshot({ path: testInfo.outputPath('home.png'), animations: 'disabled', fullPage: true })
  if (isMobile) {
    await page.setViewportSize({ width: 320, height: 568 })
    await expect(page.getByTestId('home-hero-connect-cta')).toBeInViewport({ ratio: 1 })
    await expect(page.getByTestId('home-hero-sample-cta')).toBeInViewport({ ratio: 1 })
  }
  await page.getByTestId('home-hero-connect-cta').click()
  await expect(root).not.toHaveAttribute('data-league-theme')
  await expect(scene).toBeVisible()
  const connect = page.getByRole('button', { name: 'Connect with PoE Account' })
  await expect(connect).toBeInViewport({ ratio: 1 })
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: testInfo.outputPath('sign-in.png'), animations: 'disabled' })

  await page.emulateMedia({ forcedColors: 'active' })
  await expect(scene).toBeHidden()
  await expect(connect).toBeInViewport()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Back to home' })).toBeFocused()

  await page.getByRole('link', { name: 'Privacy', exact: true }).click()
  await expect(page).toHaveURL(/\/legal\/privacy\/?$/)
  await expect(root).not.toHaveAttribute('data-league-theme')
  await expect(root).toHaveAttribute('data-theme', 'dark')
  expect(decorationRequests).toEqual([])
})

test('initial HTML declares dark before scripts run', async ({ request }) => {
  for (const path of ['/', '/auth/login', '/dashboard/economy', '/preview', '/preview/analysis', '/legal/privacy']) {
    const response = await request.get(path)
    expect(response.ok()).toBe(true)
    const html = await response.text()
    expect(html).toMatch(/<html\b[^>]*class="dark"[^>]*data-theme="dark"/)
    expect(html).toContain('<meta name="color-scheme" content="dark"')
  }
})

test('the focused chart period stays visible in a short viewport', async ({ page }) => {
  await mockApp(page, 'poe1')
  await page.route('**/rest/v1/group_wealth_history?*', (route) => route.fulfill({
    json: [{
      id: 'fixture-history',
      created_at: '2026-11-19T16:00:00Z',
      total_wealth_chaos: 1240,
      member_count: 1,
      strategy_id: null,
      triggered_by_user_id: userId,
      member_wealth_breakdown: [],
      pricing_summary: null,
    }],
  }))
  await page.setViewportSize({ width: 720, height: 415 })
  await page.goto('/dashboard')
  const period = page.getByRole('button', { name: /wealth history time period/i })
  await period.scrollIntoViewIfNeeded()
  await period.press('Enter')

  const selected = page.getByRole('option', { name: '7 days', exact: true })
  await expect(selected).toBeFocused()
  await expect(selected).toBeInViewport({ ratio: 0.98 })
  await page.keyboard.press('Escape')
  await expect(period).toBeFocused()
})

test('member roster reflows beside details and equipment works by hover, keyboard, and touch', async ({ page }, testInfo) => {
  await mockApp(page, 'poe1')
  const characterId = '70000000-0000-0000-0000-000000000001'
  const character = {
    id: characterId, user_id: userId, name: 'Fixture Witch', class: 'Witch',
    level: 91, ascendancy_class: 1, group_id: groupId, league: 'Covens', is_active: true,
  }
  await page.route('**/rest/v1/characters?*', (route) => route.fulfill({ json: [character] }))
  const item: CharacterProfileItem = {
    id: 'fixture-helmet', slot: 'Helm', name: 'Fixture Crown', typeLine: 'Iron Hat', baseType: 'Iron Hat',
    icon: null, rarity: 'Rare', frameType: 2, itemLevel: 83, identified: true,
    corrupted: true, fractured: false, synthesised: false, veiled: false,
    influences: [], note: null, width: 2, height: 2,
    sockets: [{ group: 0, color: 'B' }], socketedItems: [],
    properties: [{ name: 'Armour', values: ['34'] }], requirements: [],
    implicitMods: [], explicitMods: [
      '+42 to maximum Life',
      'Gain increased Armour and Energy Shield for each equipped item with an Evasion Rating requirement',
    ], craftedMods: [], fracturedMods: [],
    enchantMods: [], veiledMods: [], modifiers: [],
  }
  await page.route('**/rest/v1/character_profile_snapshots?*', (route) => route.fulfill({ json: [{
    id: profileId, group_id: groupId, user_id: userId, character_id: characterId,
    character_name: 'Fixture Witch', class: 'Witch', ascendancy_class: null,
    level: 91, league: 'Covens', visibility: 'group_only', last_synced_at: '2026-11-18T00:00:00Z',
    gear: [item], inventory: [], jewels: [], atlas_tree: { url: null, hashes: [], league: 'Covens' },
  }] }))

  const isMobile = testInfo.project.name === 'chromium-mobile'
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/dashboard/members')
  const trigger = page.getByRole('button', { name: `Helmet: ${item.name}`, exact: true })
  await expect(trigger).toBeVisible()
  const member = page.getByRole('button', { name: 'View Fixture Player', exact: true })
  const roster = page.getByRole('list', { name: 'Party roster' })
  await expect(roster.getByRole('button', { name: 'View Fixture Player', exact: true })).toBeVisible()
  await expect(member).toContainText(character.name)
  const rosterBounds = (await roster.boundingBox())!
  const detailBounds = (await page.getByRole('heading', { name: /Fixture Player/ }).boundingBox())!
  expect(isMobile ? detailBounds.y > rosterBounds.y : detailBounds.x > rosterBounds.x + rosterBounds.width).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('members.png'), animations: 'disabled' })

  if (!isMobile) {
    await trigger.hover()
    const overlay = page.getByRole('tooltip').filter({ hasText: item.name })
    await expect(overlay.getByText(item.explicitMods[0], { exact: true })).toBeVisible()
    await expect(overlay.getByText(item.explicitMods[1], { exact: true })).toBeInViewport()
    await expect(overlay).toBeInViewport({ ratio: 0.99 })
    await page.screenshot({ path: testInfo.outputPath('equipment-hover.png'), animations: 'disabled' })
    await member.hover()
    await expect(overlay).toHaveCount(0)
  }

  if (isMobile) await trigger.tap()
  else await trigger.press('Enter')
  const dialog = page.getByRole('dialog', { name: item.name, exact: true })
  await expect(dialog).toBeInViewport()
  await expect(dialog.getByText(item.explicitMods[0], { exact: true })).toBeVisible()
  await expect(dialog.getByText(item.explicitMods[1], { exact: true })).toBeInViewport()
  await expect(dialog.getByText('Corrupted', { exact: true })).toBeVisible()
  await expect(dialog).toHaveCSS('background-color', overlayColor)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: testInfo.outputPath('equipment-details.png'), animations: 'disabled' })

  if (isMobile) await dialog.getByRole('button', { name: /close/i }).tap()
  else {
    await expect(dialog).toBeFocused()
    await page.keyboard.press('Escape')
  }
  await expect(dialog).toHaveCount(0)
  if (!isMobile) await expect(trigger).toBeFocused()
  expect(errors).toEqual([])
})
