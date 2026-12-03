import AxeBuilder from '@axe-core/playwright'
import { expect, test } from './fixture'
import { finderListing } from './ui-data'

const publicRoutes = [
  '/',
  '/auth/login',
  '/preview/analysis',
  '/preview/strategies',
  '/preview/services',
  '/preview/search',
  '/legal/security',
]

test.describe('public application shell', () => {
  for (const route of publicRoutes) {
    test(`${route} renders a stable, accessible viewport`, async ({ page }) => {
      await page.goto(route)
      await expect(page.locator('h1')).toHaveCount(1)

      const viewport = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        currentLinks: document.querySelectorAll('[aria-current="page"]').length,
      }))

      expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth + 1)
      expect(viewport.currentLinks).toBeLessThanOrEqual(1)

      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
      const seriousViolations = results.violations.filter(
        (violation) => violation.impact === 'serious' || violation.impact === 'critical',
      )
      expect(seriousViolations).toEqual([])
    })
  }

  test('home leads with joining a party and exploring the sample', async ({ page }) => {
    await page.goto('/')

    const hero = page.getByTestId('home-hero-ctas')
    await expect(hero.getByRole('link', { name: 'Create or join a party' }))
      .toHaveAttribute('href', '/auth/login?next=%2Fdashboard')
    await expect(hero.getByRole('link', { name: 'Explore a sample party' }))
      .toHaveAttribute('href', '/preview')
    await expect(page.getByRole('link', { name: 'Try public analysis' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Find a party' })).toHaveAttribute('href', '/party-finder')
    await hero.getByRole('link', { name: 'Explore a sample party' }).click()
    await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible()
  })

  test('Party Finder is accessible from home even when recruitment is empty', async ({ page }) => {
    await page.route('**/rest/v1/rpc/get_party_finder_league', (route) => route.fulfill({ json: finderListing.league }))
    await page.goto('/')
    await page.getByRole('link', { name: 'Find a party' }).click()
    await expect(page.getByText('No parties recruiting yet', { exact: true })).toBeVisible()
    await expect(page.getByText(/PoE1.*Covens.*PC Softcore Trade/)).toBeVisible()
    await expect(page.getByRole('link', { name: 'PoE Party Discord' })).toBeVisible()
  })

  test('home offers Party Finder when recruitment is open', async ({ page }) => {
    await page.route('**/rest/v1/rpc/list_party_finder_listings', (route) =>
      route.fulfill({ json: [finderListing] }),
    )
    await page.goto('/')
    await page.getByRole('link', { name: 'Find a party' }).click()
    await expect(page.getByRole('link', { name: finderListing.title })).toBeVisible()
  })

  test('login keeps the OAuth action in the initial mobile viewport', async ({ page }) => {
    await page.addInitScript(() => {
      window.sessionStorage.setItem(
        'poe-session-tab',
        JSON.stringify({
          state: {
            sessId: 'must-be-removed',
            cfClearance: 'must-be-removed',
            selectedTabIds: ['currency-tab'],
          },
        }),
      )
      window.localStorage.setItem('poe-session', 'must-be-removed')
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/auth/login')

    const connectButton = page.getByRole('button', { name: /connect with poe account/i })
    await expect(connectButton).toBeVisible()
    await expect(page.getByPlaceholder('POESESSID')).toHaveCount(0)
    await expect(page.getByText(/local development transport/i)).toHaveCount(0)
    const box = await connectButton.boundingBox()
    expect(box).not.toBeNull()
    expect((box?.y ?? Number.POSITIVE_INFINITY) + (box?.height ?? 0)).toBeLessThanOrEqual(844)

    const storage = await page.evaluate(() => ({
      legacySession: window.sessionStorage.getItem('poe-session-tab'),
      legacyLocal: window.localStorage.getItem('poe-session'),
      selection: window.sessionStorage.getItem('poe-stash-tab-selection'),
    }))
    expect(storage.legacySession).toBeNull()
    expect(storage.legacyLocal).toBeNull()
    expect(storage.selection).toContain('currency-tab')
    expect(storage.selection).not.toContain('must-be-removed')
  })

  test('login can retry the account handoff and keep the return destination', async ({ page }) => {
    await page.addInitScript(() => {
      const digest = SubtleCrypto.prototype.digest
      SubtleCrypto.prototype.digest = async function (...args) {
        SubtleCrypto.prototype.digest = digest
        if (args[0] === 'SHA-256') throw new Error('Simulated first PKCE failure')
        return digest.apply(this, args)
      }
    })
    await page.route('https://www.pathofexile.com/oauth/authorize?**', (route) => route.fulfill({
      contentType: 'text/html',
      body: '<h1>Mock Path of Exile sign-in</h1>',
    }))
    await page.goto('/auth/login?next=%2Fpreview%2Feconomy')

    const connect = page.getByRole('button', { name: 'Connect with PoE Account' })
    await connect.click()
    await expect(page.getByRole('alert')).toContainText(/could not open path of exile sign-in/i)
    await expect(connect).toBeEnabled()
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('poe-party:post-login-redirect')))
      .toBe('/dashboard/economy')

    await connect.click()
    await expect(page.getByRole('heading', { name: 'Mock Path of Exile sign-in' })).toBeVisible()
    expect(new URL(page.url()).searchParams.get('code_challenge_method')).toBe('S256')
  })
})
