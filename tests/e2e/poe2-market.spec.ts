import { expect, test } from './fixture'
import { covensWorkspace, mockApp, poe2GroupId } from './ui-data'

const poe1 = { ...covensWorkspace, name: 'PoE1 Market Party', league: 'Standard' }
const poe2 = { ...poe1, id: poe2GroupId, name: 'PoE2 Market Party', game: 'poe2' }
const catalogue = '**/api/ninja/poe2/api/economy/leagues'
const exchange = '**/api/ninja/poe2/api/economy/exchange/current/overview?*'
const quote = { primary: 'divine', rates: { exalted: 2000, chaos: 5 } }
const marketNotice = 'For now, Economy shows public market prices for your league. Stash snapshots and party wealth tracking are pending PoE2 stash access in the Grinding Gear Games API.'

test('PoE2 Economy searches beyond the overview and uses exact-league prices and images', async ({ page }) => {
  await mockApp(page, 'poe1', [], { workspaces: [poe1, poe2] })
  await page.route(catalogue, (route) => route.fulfill({ json: [{ id: 'Standard' }] }))
  await page.route(exchange, (route) => {
    const request = new URL(route.request().url())
    expect(request.searchParams.get('league')).toBe('Standard')
    const isRunes = request.searchParams.get('type') === 'Runes'
    const lines = Array.from({ length: 10 }, (_, index) => ({ id: `common-${index}`, primaryValue: index + 1 }))
    const items = lines.map(({ id }) => ({ id, name: `Common rune ${id}` }))
    return route.fulfill({ json: {
      core: quote,
      lines: isRunes ? [...lines, { id: 'deep', primaryValue: 0.00375 }, { id: 'broken', primaryValue: 0.002 }] : [],
      items: isRunes ? [...items, { id: 'deep', name: 'Deep Rune', image: '/gen/image/deep-rune.png' },
        { id: 'broken', name: 'Broken Rune', image: '/gen/image/broken-rune.png' }] : [],
    } })
  })
  await page.route('https://web.poecdn.com/gen/image/broken-rune.png', (route) => route.abort())

  await page.goto('/dashboard/economy')
  await expect(page.getByRole('heading', { name: 'Economy', exact: true })).toBeVisible()
  const notice = page.getByText(marketNotice, { exact: true })
  await expect(notice).toHaveCount(0)
  await page.getByRole('button', { name: /switch group/i }).click()
  await page.getByRole('menuitemradio', { name: poe2.name }).click()
  const search = page.getByRole('searchbox', { name: 'Find a currency or exchange item' })
  await expect(notice).toBeVisible()
  await expect(search).toBeVisible()
  await expect(page.getByText('Deep Rune', { exact: true })).toHaveCount(0)
  await search.fill('Deep rune')
  const rune = page.getByRole('listitem').filter({ hasText: 'Deep Rune' })
  await expect(rune).toContainText(/7[.,]5 ex/)
  const artwork = rune.locator('img')
  await expect(artwork).toHaveAttribute('src', 'https://web.poecdn.com/gen/image/deep-rune.png')
  await expect.poll(() => artwork.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
  const currency = page.getByRole('switch', { name: 'Display amounts in Divine Orbs' })
  await currency.click()
  await expect(currency).toHaveAttribute('title', 'Use Exalted Orbs')
  await expect(rune).toContainText(/0[.,]0038 div/)

  await search.fill('broken')
  const brokenRune = page.getByRole('listitem').filter({ hasText: 'Broken Rune' })
  await expect(brokenRune.locator('svg')).toBeVisible()
  await expect(brokenRune.locator('img')).toHaveCount(0)
  await search.fill('no matching item')
  await expect(page.getByText('No matching items')).toBeVisible()

  await page.getByRole('button', { name: /switch group/i }).click()
  await page.getByRole('menuitemradio', { name: poe1.name }).click()
  await expect(currency).toHaveAttribute('title', 'Use Chaos Orbs')
  await expect(search).toHaveCount(0)
  await expect(notice).toHaveCount(0)
})

test('an unpublished PoE2 league can be checked again without falling back to Standard', async ({ page }) => {
  await mockApp(page, 'poe1', [], { workspaces: [poe1, { ...poe2, league: 'New League' }] })
  let published = false
  let exchangeAvailable = false
  const requestedLeagues: string[] = []
  await page.route(catalogue, (route) => route.fulfill({ json: [
    { id: 'Standard' }, ...(published ? [{ id: 'New League' }] : []),
  ] }))
  await page.route(exchange, (route) => {
    const params = new URL(route.request().url()).searchParams
    requestedLeagues.push(params.get('league') ?? '')
    const currency = params.get('type') === 'Currency'
    return route.fulfill(currency && exchangeAvailable ? {
      json: { core: quote, lines: [{ id: 'new', primaryValue: 0.5 }], items: [{ id: 'new', name: 'New League Orb' }] },
    } : { status: 503 })
  })
  await page.goto('/dashboard/economy')
  await page.getByRole('button', { name: /switch group/i }).click()
  await page.getByRole('menuitemradio', { name: poe2.name }).click()
  const notice = page.getByText(marketNotice, { exact: true })
  await expect(page.getByText('poe.ninja hasn’t published market prices for New League yet.')).toBeVisible()
  await expect(notice).toBeVisible()
  expect(requestedLeagues).toEqual([])

  published = true
  await page.getByRole('button', { name: 'Check again' }).click()
  await expect(page.getByText('Couldn’t load market prices', { exact: true })).toBeVisible()
  await expect(notice).toBeVisible()

  exchangeAvailable = true
  await page.getByRole('button', { name: 'Try again', exact: true }).click()
  await expect(page.getByText('New League Orb')).toBeVisible()
  await expect(page.getByText('Some market categories could not load.')).toBeVisible()
  expect(new Set(requestedLeagues)).toEqual(new Set(['New League']))
})
