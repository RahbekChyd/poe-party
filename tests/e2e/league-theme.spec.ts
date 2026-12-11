import type { CharacterProfileItem } from '../../src/lib/character-profile'
import { expect, groupId, test, userId } from './fixture'
import { groupName, mockApp, profileId, standardWorkspace } from './ui-data'

const canvasColor = 'rgb(5, 5, 5)'
const actionColor = 'rgb(215, 173, 96)'
const overlayColor = 'rgb(25, 25, 27)'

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
  const switcher = page.getByRole('button', { name: /switch group/i })
  const menu = page.getByRole('menu', { name: /switch group/i })
  const popover = page.locator('.dropdown__popover').filter({ has: menu })
  const primary = page.getByRole('link', { name: 'Browse strategies' })
  await expect(root).not.toHaveAttribute('data-league-theme')
  await expect(root).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('body')).toHaveCSS('background-color', canvasColor)
  await expect(main).toHaveCSS('background-image', 'none')
  await expect(page.getByRole('banner')).toHaveCount(0)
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

test('workspace controls move between the rail and dock without remounting', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'Exercises CSS breakpoints in one context')
  await mockApp(page, 'poe1', [standardWorkspace], { runMapResult: 'complete' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/dashboard')

  const rail = page.getByRole('complementary', { name: 'Workspace sidebar' })
  const brand = rail.getByRole('link', { name: 'PoE Party dashboard' })
  const switcher = page.getByRole('button', { name: /switch group/i })
  const account = page.getByRole('button', { name: 'Account menu' })
  const currency = page.getByRole('switch', { name: 'Display amounts in Divine Orbs' })
  await expect(brand).toBeVisible()
  await expect(rail.getByRole('button', { name: /switch group/i })).toBeVisible()
  await expect(account).toBeVisible()
  await expect(rail.locator('.workspace-sidebar-brand')).toHaveCSS('border-bottom-width', '0px')
  await expect(page.locator('.workspace-context')).toHaveCSS('border-top-width', '0px')
  const currentPage = rail.getByRole('link', { name: 'Today' })
  await expect(currentPage).toHaveAttribute('aria-current', 'page')
  await expect(currentPage).toHaveCSS('background-image', /linear-gradient/)
  const desktopRail = (await rail.boundingBox())!
  const desktopSwitcher = (await switcher.boundingBox())!
  const desktopAccount = (await account.boundingBox())!
  const avatar = (await account.getByText('FI', { exact: true }).boundingBox())!
  expect(Math.abs(avatar.x + avatar.width / 2 - desktopAccount.x - desktopAccount.width / 2)).toBeLessThanOrEqual(1)
  expect(Math.abs(avatar.y + avatar.height / 2 - desktopAccount.y - desktopAccount.height / 2)).toBeLessThanOrEqual(1)
  expect(desktopRail.y).toBe(0)
  expect(desktopRail.height).toBe(900)
  expect(desktopSwitcher.x + desktopSwitcher.width).toBeLessThanOrEqual(desktopRail.x + desktopRail.width)
  expect(desktopSwitcher.y).toBeGreaterThan(800)
  expect(desktopAccount.x).toBeGreaterThan(1280)
  expect(desktopAccount.y).toBeLessThan(40)
  await page.screenshot({ path: testInfo.outputPath('desktop-today.png'), animations: 'disabled' })

  const reading = page.locator('.workspace-reading')
  await reading.evaluate((element) => { element.scrollTop = element.scrollHeight })
  expect((await switcher.boundingBox())!.y).toBe(desktopSwitcher.y)
  expect((await account.boundingBox())!.y).toBe(desktopAccount.y)
  const footer = page.getByRole('contentinfo')
  await expect(footer).toBeInViewport({ ratio: 0.99 })
  expect((await footer.boundingBox())!.x).toBe(desktopRail.x + desktopRail.width)
  await page.screenshot({ path: testInfo.outputPath('desktop-footer.png'), animations: 'disabled' })

  await reading.evaluate((element) => { element.scrollTop = 0 })
  await account.click()
  await expect(page.getByRole('menuitem', { name: /Last snapshot:/ })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('desktop-account.png'), animations: 'disabled' })
  await page.keyboard.press('Escape')
  await expect(account).toBeFocused()

  const switcherElement = await switcher.elementHandle()
  const accountElement = await account.elementHandle()
  await switcher.click()
  const menu = page.getByRole('menu', { name: /switch group/i })
  await expect(menu).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('desktop-switcher.png'), animations: 'disabled' })

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(rail).toBeHidden()
  await expect(switcher).toHaveCount(1)
  await expect(account).toHaveCount(1)
  expect(await switcher.evaluate((element, before) => element === before, switcherElement)).toBe(true)
  expect(await account.evaluate((element, before) => element === before, accountElement)).toBe(true)
  await expect(menu).toBeInViewport()
  await page.screenshot({ path: testInfo.outputPath('mobile-switcher.png'), animations: 'disabled' })
  await page.keyboard.press('Escape')
  await expect(switcher).toBeFocused()

  const dock = page.getByRole('navigation', { name: 'Primary dashboard' })
  const mobileDock = (await dock.boundingBox())!
  for (const control of [switcher, currency, account]) {
    const bounds = (await control.boundingBox())!
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(mobileDock.y)
  }
  await page.screenshot({ path: testInfo.outputPath('mobile-today.png'), animations: 'disabled' })

  await page.setViewportSize({ width: 667, height: 375 })
  await switcher.click()
  await page.keyboard.press('End')
  const finder = menu.getByRole('menuitemradio', { name: 'Find a party' })
  await expect(finder).toBeFocused()
  await expect(finder).toBeInViewport({ ratio: 0.96 })
  await page.keyboard.press('Escape')
  await expect(switcher).toBeFocused()
  await page.setViewportSize({ width: 390, height: 844 })

  await expect(currency).toHaveAttribute('aria-checked', 'false')
  await currency.click()
  await expect(currency).toHaveAttribute('aria-checked', 'true')

  await account.click()
  await expect(page.getByRole('menuitem', { name: /Show amounts in/ })).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('mobile-account.png'), animations: 'disabled' })
  await page.getByRole('menuitem', { name: /Last snapshot:/ }).click()
  await expect(page.getByRole('heading', { name: 'Economy', level: 1 })).toBeVisible()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ forcedColors: 'active' })
  const economyLink = rail.getByRole('link', { name: 'Economy' })
  await expect(economyLink).toHaveAttribute('aria-current', 'page')
  await expect(economyLink).toHaveCSS('text-decoration-line', 'underline')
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
  const accountName = 'VeryLongAccountNameForRosterCheck#1234'
  await page.route('**/rest/v1/group_members?*', (route) => {
    const select = new URL(route.request().url()).searchParams.get('select')
    if (!select?.includes('user:users')) return route.fallback()
    return route.fulfill({ json: [{
      role: 'admin',
      user: { id: userId, display_name: null, poe_account_name: accountName },
    }] })
  })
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
  await page.setViewportSize(isMobile ? { width: 320, height: 844 } : { width: 1440, height: 900 })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/dashboard/members')
  const trigger = page.getByRole('button', { name: `Helmet: ${item.name}`, exact: true })
  await expect(trigger).toBeVisible()
  const roster = page.getByRole('list', { name: 'Party roster' })
  const member = roster.getByRole('button', { name: `View ${accountName}`, exact: true })
  await expect(member).toBeVisible()
  await expect(member).toContainText(character.name)
  const account = member.getByText(accountName, { exact: true })
  await expect(account).toHaveAttribute('title', accountName)
  await expect(account).toHaveCSS('text-overflow', 'ellipsis')
  expect(await account.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true)
  const marker = member.getByText('(you)', { exact: true })
  await expect(marker).toHaveCSS('white-space', 'nowrap')
  const markerBounds = (await marker.boundingBox())!
  const accountBounds = (await account.boundingBox())!
  expect(markerBounds.y).toBeLessThan(accountBounds.y + accountBounds.height)
  const portrait = roster.getByRole('img', { name: 'Necromancer', exact: true })
  await expect(portrait).toHaveAttribute('src', /\/class-art\/ascendancies\/Necromancer\.png$/)
  await expect.poll(() => portrait.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
  const rosterBounds = (await roster.boundingBox())!
  const detailBounds = (await page.getByRole('heading', { name: accountName }).boundingBox())!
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
