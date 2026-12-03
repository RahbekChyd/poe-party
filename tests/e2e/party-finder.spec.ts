import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import { expect, groupId, seedSignedIn, test } from './fixture'
import { covensWorkspace, finderListing as listing, mockApp, standardWorkspace } from './ui-data'

const listingPath = `/party-finder/${listing.id}`
const standardListing = {
  ...listing,
  id: '550e8400-e29b-41d4-a716-446655440001',
  title: 'Standard map party',
  league: standardWorkspace.league,
}
const privateWorkspace = {
  ...covensWorkspace,
  name: 'Fixture private party',
  league: 'Fixture private league with a long name (PL12345)',
}
const privateListing = {
  ...listing,
  id: '550e8400-e29b-41d4-a716-446655440002',
  title: 'Private map party',
  league: privateWorkspace.league,
  is_private: true,
}
const privateListingPath = `/party-finder/${privateListing.id}`

test.use({ timezoneId: 'UTC' })

const publicDetails = {
  roles: ['carry', 'aurabot'],
  play_times: [],
  time_zone: 'UTC',
  region: 'europe',
  languages: ['en', 'de'],
  other: '',
}
const privateDetails = {
  roles: ['carry', 'aurabot'],
  play_times: [{ days: [5, 6], start: '22:30', end: '01:00' }],
  time_zone: 'Europe/Copenhagen',
  region: 'europe',
  languages: ['en', 'de'],
  other: 'T16 maps. Split loot evenly.',
}

function leaguePicker(page: Page) {
  return page.getByRole('button', { name: /\bleague\b/i })
}

async function mockPrivateLeagueOptions(page: Page) {
  let verified = false
  await page.route('**/functions/v1/poe-public-leagues', route => {
    const body = route.request().postDataJSON()
    if (body?.purpose !== 'party-finder' || !body.include_account) return route.fallback()
    expect(body.game).toBe('poe1')
    verified = true
    return route.fulfill({ json: {
      leagues: [
        { id: listing.league, is_private: false },
        { id: standardListing.league, is_private: false },
        { id: privateListing.league, is_private: true },
      ],
      suggested_league: body.suggest_character ? privateListing.league : null,
    } })
  })
  return () => verified
}

function editorFor(page: Page, listingName: Locator) {
  return page.locator('form').filter({ has: listingName })
}

async function chooseListingOption(page: Page, editor: Locator, field: RegExp, option: string) {
  const trigger = editor.getByRole('button', { name: field })
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

async function fillListing(page: Page, name: Locator, title: string, details: typeof privateDetails) {
  const editor = editorFor(page, name)
  await name.fill(title)
  const carry = editor.getByRole('checkbox', { name: 'Carry / DPS', exact: true })
  await carry.press('Space')
  await expect(carry).toBeChecked()
  await editor.getByRole('checkbox', { name: 'Aurabot', exact: true }).press('Space')

  if (details.play_times.length) {
    const [window] = details.play_times
    await editor.getByRole('button', { name: 'Add time slot' }).click()
    await editor.getByRole('checkbox', { name: 'Friday', exact: true }).press('Space')
    await editor.getByRole('checkbox', { name: 'Saturday', exact: true }).press('Space')
    await chooseListingOption(page, editor, /\bstart time\b/i, window.start)
    await chooseListingOption(page, editor, /\bend time\b/i, window.end)
    await chooseListingOption(page, editor, /\btime zone\b/i, details.time_zone)
    await expect(editor.getByText('Ends the next day.')).toBeVisible()
  }

  await chooseListingOption(page, editor, /\bregion\b/i, 'Europe')
  await chooseListingOption(page, editor, /\blanguage\b/i, 'English')
  await chooseListingOption(page, editor, /\blanguage\b/i, 'German')
  if (await editor.getByRole('button', { name: /\blanguage\b/i }).getAttribute('aria-expanded') === 'true') {
    await page.keyboard.press('Escape')
  }
  if (details.other) await editor.getByRole('textbox', { name: /\bother\b/i }).fill(details.other)
}

test('anonymous players can filter older listings and keep the deep link at sign-in', async ({ page }) => {
  await page.route('**/rest/v1/rpc/list_party_finder_listings', route => route.fulfill({ json: [listing] }))
  await page.route('**/rest/v1/rpc/get_party_finder_listing', route => route.fulfill({ json: listing }))
  await page.goto('/party-finder')
  await expect(page.getByRole('link', { name: listing.title })).toBeVisible()
  await expect(page.getByRole('button', { name: /^(Post a listing|Manage listing)$/ })).toHaveCount(0)
  const search = page.getByRole('searchbox', { name: 'Filter listings' })
  await search.fill('No matching gateway')
  await expect(page.getByText('No listings match your search.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(search).toHaveValue('')
  await search.fill('Amsterdam')
  await page.getByRole('link', { name: listing.title }).click()
  await expect(page.getByRole('heading', { name: listing.title, level: 1 })).toBeVisible()
  const details = page.getByRole('region', { name: 'Recruiting details' })
  for (const value of [listing.roles, listing.schedule, listing.gateway, listing.language, listing.activity, listing.loot_split]) {
    await expect(details.getByText(value)).toBeVisible()
  }

  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(violations.filter(item => item.impact === 'serious' || item.impact === 'critical')).toEqual([])

  await page.getByRole('link', { name: 'Sign in with PoE to apply' }).click()
  const login = new URL(page.url())
  expect(login.pathname).toBe('/auth/login')
  expect(login.searchParams.get('next')).toBe(listingPath)
})

test('anonymous players can switch between public league boards', async ({ page }) => {
  await page.route('**/rest/v1/rpc/list_party_finder_listings', route => {
    const { p_league: league } = route.request().postDataJSON()
    expect([listing.league, standardListing.league]).toContain(league)
    const publicListing = league === standardListing.league ? standardListing : listing
    return route.fulfill({ json: [publicListing, privateListing] })
  })
  await page.goto('/party-finder')
  await expect(page.getByRole('link', { name: listing.title })).toBeVisible()
  await expect(leaguePicker(page)).toContainText(listing.league)
  await leaguePicker(page).click()
  await expect(page.getByRole('option', { name: privateListing.league })).toHaveCount(0)
  await page.getByRole('option', { name: standardListing.league, exact: true }).click()
  await expect(page.getByRole('link', { name: standardListing.title })).toBeVisible()
  await expect(page.getByRole('link', { name: listing.title })).toHaveCount(0)
  await expect(page.getByText(privateListing.title)).toHaveCount(0)
})

test('an eligible founder can open and explicitly publish a public listing', async ({ page }) => {
  await mockApp(page, 'poe1', [], { workspaces: [covensWorkspace] })
  let published: typeof publicDetails | null = null
  const updatedOther = 'Loot goes to the mapper. Casual T16 rotation.'
  await page.route('**/rest/v1/rpc/my_party_finder_groups', route => {
    expect(route.request().postDataJSON()).toEqual({ p_league: listing.league })
    return route.fulfill({ json: [{
      id: groupId, name: 'Fixture public party', league: listing.league, is_private: false,
      listing: published ? { ...listing, details: published } : null,
      listing_id: published ? listing.id : null, listing_open: published !== null,
    }] })
  })
  await page.route('**/rest/v1/rpc/list_party_finder_listings', route =>
    route.fulfill({ json: published ? [{ ...listing, details: published }] : [] }),
  )
  await page.route('**/rest/v1/rpc/publish_party_finder_listing_details', route => {
    const expected = published ? { ...publicDetails, other: updatedOther } : publicDetails
    expect(route.request().postDataJSON()).toEqual({ p_group_id: groupId, p_title: listing.title, p_details: expected })
    published = expected
    return route.fulfill({ json: listing.id })
  })

  await page.goto('/party-finder')
  await expect(page.getByText('No parties recruiting yet', { exact: true })).toBeVisible()
  await expect(leaguePicker(page)).toContainText(listing.league)
  await page.getByRole('button', { name: 'Post a listing', exact: true }).click()
  const publicName = page.getByRole('textbox', { name: 'Public listing name' })
  await expect(publicName).toBeVisible()
  await expect(publicName).toBeFocused()
  await expect(publicName).toHaveValue('')
  expect(published).toBeNull()
  await fillListing(page, publicName, listing.title, publicDetails)
  const editor = editorFor(page, publicName)
  await expect(editor.getByRole('textbox', { name: /\bother\b/i })).toHaveValue('')
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(violations.filter(item => item.impact === 'serious' || item.impact === 'critical')).toEqual([])
  await page.getByRole('button', { name: 'Publish for seven days' }).click()
  const card = page.getByRole('article').filter({ has: page.getByRole('link', { name: listing.title }) })
  await expect(card).toContainText('Carry / DPS')
  await expect(card).toContainText('Aurabot')
  await expect(card).toContainText('Flexible')
  expect(published).toEqual(publicDetails)
  await page.locator('header').getByRole('button', { name: 'Manage listing', exact: true }).click()
  await expect(publicName).toBeFocused()
  await expect(publicName).toHaveValue(listing.title)
  await editor.getByRole('textbox', { name: /\bother\b/i }).fill(updatedOther)
  await page.getByRole('button', { name: 'Save and renew' }).click()
  await expect(page.getByRole('region', { name: 'Recruiting parties' }).getByText(updatedOther)).toBeVisible()
  expect(published).toEqual({ ...publicDetails, other: updatedOther })
})

test('managing an older listing carries its free text into Other', async ({ page }) => {
  await mockApp(page, 'poe1', [], { workspaces: [covensWorkspace] })
  await page.route('**/rest/v1/rpc/my_party_finder_groups', route => route.fulfill({ json: [{
    id: groupId, name: 'Fixture public party', league: listing.league, is_private: false,
    listing: { ...listing, details: null }, listing_id: listing.id, listing_open: true,
  }] }))

  await page.goto('/party-finder')
  await page.locator('header').getByRole('button', { name: 'Manage listing', exact: true }).click()
  const publicName = page.getByRole('textbox', { name: /^Public listing name\*?$/ })
  await expect(publicName).toHaveValue(listing.title)
  const editor = editorFor(page, publicName)
  await expect(editor.getByRole('checkbox', { name: listing.roles, exact: true })).toBeChecked()
  await expect(editor.getByRole('button', { name: /\bregion\b/i })).toContainText('Europe')
  await expect(editor.getByRole('button', { name: /\blanguage\b/i })).toContainText(listing.language)
  const other = await editor.getByRole('textbox', { name: /\bother\b/i }).inputValue()
  for (const value of [listing.schedule, listing.gateway, listing.activity, listing.loot_split]) {
    expect(other).toContain(value)
  }
})

test('eligible organizers can start a listing from the header of a populated Finder', async ({ page }) => {
  await mockApp(page, 'poe1', [], { workspaces: [covensWorkspace] })
  await page.route('**/rest/v1/rpc/my_party_finder_groups', route => route.fulfill({ json: [{
    id: groupId, name: 'Fixture public party', league: listing.league, is_private: false,
    listing: null, listing_id: null, listing_open: false,
  }] }))
  await page.route('**/rest/v1/rpc/list_party_finder_listings', route => route.fulfill({ json: [listing] }))

  await page.goto('/party-finder')
  await expect(page.getByRole('link', { name: listing.title })).toBeVisible()
  await page.locator('header').getByRole('button', { name: 'Post a listing', exact: true }).click()
  const publicName = page.getByRole('textbox', { name: 'Public listing name' })
  await expect(publicName).toBeFocused()
  await expect(publicName).toHaveValue('')
})

test('an active private workspace sets the board and supplies the posting party', async ({ page }, testInfo) => {
  if (testInfo.project.name === 'chromium-mobile') await page.setViewportSize({ width: 320, height: 568 })
  await mockApp(page, 'poe1', [], { workspaces: [standardWorkspace, privateWorkspace] })
  const accountVerified = await mockPrivateLeagueOptions(page)
  let published = false
  await page.route('**/rest/v1/rpc/list_party_finder_listings', route => {
    const { p_league: league } = route.request().postDataJSON()
    if (league === privateWorkspace.league) expect(accountVerified()).toBe(true)
    const listings = league === privateWorkspace.league
      ? (published ? [{ ...privateListing, details: privateDetails }] : [])
      : [listing]
    return route.fulfill({ json: listings })
  })
  await page.route('**/rest/v1/rpc/my_party_finder_groups', route =>
    route.fulfill({ json: route.request().postDataJSON().p_league === privateWorkspace.league ? [{
      id: groupId, name: privateWorkspace.name, league: privateWorkspace.league, is_private: true,
      listing: published ? { ...privateListing, details: privateDetails } : null,
      listing_id: published ? privateListing.id : null,
      listing_open: published,
    }] : [] }),
  )
  await page.route('**/rest/v1/rpc/publish_party_finder_listing_details', route => {
    expect(route.request().postDataJSON()).toEqual({
      p_group_id: groupId, p_title: privateListing.title, p_details: privateDetails,
    })
    published = true
    return route.fulfill({ json: privateListing.id })
  })

  await page.goto('/party-finder')
  await expect(leaguePicker(page)).toContainText(privateWorkspace.league)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => document.documentElement.clientWidth),
  )
  const post = page.locator('header').getByRole('button', { name: 'Post a listing', exact: true })
  await expect(post).toBeInViewport()
  await post.click()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => document.documentElement.clientWidth),
  )
  const privateName = page.getByRole('textbox', { name: /^Listing name\*?$/ })
  await fillListing(page, privateName, privateListing.title, privateDetails)
  await page.getByRole('button', { name: 'Publish for seven days' }).click()
  const card = page.getByRole('article').filter({ has: page.getByRole('link', { name: privateListing.title }) })
  await expect(card).toContainText(privateDetails.other)
  await expect(card).toContainText(privateDetails.play_times[0].start)
  await expect(card).toContainText(privateDetails.play_times[0].end)
  await expect(card).toContainText(privateDetails.time_zone)
  const manage = page.locator('header').getByRole('button', { name: 'Manage listing', exact: true })
  await expect(manage).toBeVisible()
  await leaguePicker(page).click()
  await page.getByRole('option', { name: listing.league, exact: true }).click()
  await expect(page.getByRole('link', { name: listing.title })).toBeVisible()
  await expect(post.or(manage)).toHaveCount(0)
  await expect(page.getByRole('link', { name: privateListing.title })).toHaveCount(0)
})

test('a player without a workspace sees their current character’s available league first', async ({ page }) => {
  await mockApp(page, 'none')
  await mockPrivateLeagueOptions(page)
  await page.route('**/rest/v1/rpc/list_party_finder_listings', route =>
    route.fulfill({ json: route.request().postDataJSON().p_league === privateListing.league ? [privateListing] : [listing] }),
  )
  await page.goto('/party-finder')
  await expect(leaguePicker(page)).toContainText(privateListing.league)
  await expect(page.getByRole('link', { name: privateListing.title })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Post a listing', exact: true })).toHaveCount(0)
})

test('visitors can retry a Finder listings failure', async ({ page }) => {
  await mockApp(page)
  let available = false
  await page.route('**/rest/v1/rpc/list_party_finder_listings', route => available
    ? route.fulfill({ json: [listing] })
    : route.fulfill({ status: 503, json: { message: 'Fixture listings unavailable' } }))

  await page.goto('/party-finder')
  const retry = page.getByRole('button', { name: 'Try again' })
  await expect(retry).toBeVisible()
  available = true
  await retry.click()
  await expect(page.getByRole('link', { name: listing.title })).toBeVisible()
  await expect(retry).toHaveCount(0)
})

test('a private listing link keeps its opaque ID when sending a guest to sign in', async ({ page }) => {
  await page.route('**/rest/v1/rpc/get_party_finder_listing', route => route.fulfill({ json: privateListing }))
  await page.goto(privateListingPath)
  await expect(page.getByRole('heading', { name: 'This listing is no longer available.' })).toBeVisible()
  await expect(page.getByText(privateListing.title)).toHaveCount(0)
  await expect(page.getByText(privateListing.league)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Send application' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Sign in with PoE', exact: true }).click()
  const login = new URL(page.url())
  expect(login.pathname).toBe('/auth/login')
  expect(login.searchParams.get('next')).toBe(privateListingPath)
})

test('a signed-in player without league access sees no private listing details', async ({ page }) => {
  await seedSignedIn(page, null)
  await page.route('**/rest/v1/rpc/get_party_finder_listing', route => route.fulfill({ json: null }))
  await page.goto(privateListingPath)
  await expect(page.getByRole('heading', { name: /listing is (?:no longer )?available|listing unavailable/i })).toBeVisible()
  await expect(page.getByText(privateListing.title)).toHaveCount(0)
  await expect(page.getByText(privateListing.league)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Send application' })).toHaveCount(0)
})

test('retry verifies league access before fetching a private listing again', async ({ page }) => {
  await seedSignedIn(page, null)
  let canVerify = false
  let accountVerified = false
  await page.route('**/functions/v1/poe-public-leagues', async route => {
    if (!canVerify) {
      return route.fulfill({ json: {
        leagues: [{ id: listing.league, is_private: false }],
        suggested_league: null,
        account_unavailable: true,
      } })
    }
    // Let the listing request race ahead if the client doesn't await league verification.
    await new Promise(resolve => setTimeout(resolve, 200))
    accountVerified = true
    return route.fulfill({ json: {
      leagues: [{ id: listing.league, is_private: false }, { id: privateListing.league, is_private: true }],
      suggested_league: null,
    } })
  })
  await page.route('**/rest/v1/rpc/get_party_finder_listing', route =>
    route.fulfill({ json: accountVerified ? privateListing : null }),
  )

  await page.goto(privateListingPath)
  await expect(page.getByRole('alert')).toHaveText('Couldn’t verify your league access.')
  await expect(page.getByText(privateListing.title)).toHaveCount(0)
  canVerify = true
  await page.getByRole('button', { name: 'Try again', exact: true }).click()
  await expect(page.getByRole('heading', { name: privateListing.title, level: 1 })).toBeVisible()
})

test('a signed-in player with league access can apply from a private link without a workspace', async ({ page }) => {
  await seedSignedIn(page, null)
  const accountVerified = await mockPrivateLeagueOptions(page)
  let application: Record<string, unknown> | null = null
  await page.route('**/rest/v1/rpc/get_party_finder_listing', route => {
    expect(route.request().postDataJSON()).toEqual({ p_listing_id: privateListing.id })
    expect(accountVerified()).toBe(true)
    return route.fulfill({ json: { ...privateListing, details: privateDetails } })
  })
  await page.route('**/rest/v1/rpc/my_party_finder_applications', route =>
    route.fulfill({ json: application ? [application] : [] }),
  )
  await page.route('**/rest/v1/rpc/apply_to_party_finder_listing', async route => {
    const body = route.request().postDataJSON()
    expect(body).toEqual({ p_listing_id: privateListing.id, p_note: 'Aura support on weekends.' })
    application = {
      id: 'fixture-application',
      listing_id: privateListing.id,
      note: body.p_note,
      status: 'pending',
      is_applicant: true,
      title: privateListing.title,
      league: privateListing.league,
      is_private: true,
      contact_name: null,
    }
    await route.fulfill({ status: 204 })
  })

  await page.goto(`/auth/login?next=${encodeURIComponent(privateListingPath)}`)
  await expect(page).toHaveURL(new RegExp(`/party-finder/${privateListing.id}$`))
  await expect(page.getByRole('region', { name: 'Recruiting details' }).getByText(privateDetails.other)).toBeVisible()
  await page.getByLabel('Your role, availability, and farming experience').fill('Aura support on weekends.')
  await page.getByRole('button', { name: 'Send application' }).click()
  await expect(page.getByRole('link', { name: 'View your application' })).toBeVisible()
  await page.getByRole('link', { name: 'View your application' }).click()
  await expect(page.getByText('Sent · pending')).toBeVisible()
})
