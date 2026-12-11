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
const poe2Listing = {
  ...standardListing,
  id: '550e8400-e29b-41d4-a716-446655440003',
  title: 'PoE2 Waystone party',
  game: 'poe2',
  details: {
    roles: ['mapper', 'debuff_support'],
    play_times: [],
    time_zone: 'UTC',
    region: 'europe',
    languages: ['en', 'de'],
    other: '',
  },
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

test.use({ locale: 'da-DK', timezoneId: 'UTC' })

const publicDetails = {
  roles: ['carry', 'aurabot', 'culler', 'crybot'],
  play_times: [],
  time_zone: 'UTC',
  region: 'europe',
  languages: ['en', 'de'],
  other: '',
}
const privateDetails = {
  roles: ['carry', 'aurabot'],
  play_times: [],
  time_zone: 'UTC',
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

const openRoles = /\bopen roles\b/i

async function dismissListingOptions(page: Page, editor: Locator, field: RegExp) {
  if (await editor.getByRole('button', { name: field }).getAttribute('aria-expanded') === 'true') {
    await page.keyboard.press('Escape')
  }
}

async function fillListing(page: Page, name: Locator, title: string, roleLabels: string[], other = '') {
  const editor = editorFor(page, name)
  await name.fill(title)
  for (const role of roleLabels) await chooseListingOption(page, editor, openRoles, role)
  await dismissListingOptions(page, editor, openRoles)
  await chooseListingOption(page, editor, /\bregion\b/i, 'Europe')
  await chooseListingOption(page, editor, /\blanguage\b/i, 'English')
  await chooseListingOption(page, editor, /\blanguage\b/i, 'German')
  await dismissListingOptions(page, editor, /\blanguage\b/i)
  if (other) await editor.getByRole('textbox', { name: /\bother\b/i }).fill(other)
}

test('anonymous players can filter older listings and keep the deep link at sign-in', async ({ page }) => {
  await page.route('**/rest/v1/rpc/list_party_finder_listings', route => route.fulfill({ json: [listing] }))
  await page.route('**/rest/v1/rpc/get_party_finder_listing', route => route.fulfill({ json: listing }))
  await page.goto('/party-finder')
  const listingLink = page.getByRole('link', { name: listing.title, exact: true })
  await expect(listingLink).toBeVisible()
  await expect(listingLink).not.toContainText(listing.schedule)
  await expect(page.getByRole('link', { name: /^(Post a listing|Manage listing)$/ })).toHaveCount(0)
  const search = page.getByRole('searchbox', { name: 'Filter listings' })
  await search.fill(listing.schedule)
  await expect(page.getByText('No listings match your search.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(search).toHaveValue('')
  await search.fill('Amsterdam')
  await listingLink.getByText(listing.gateway, { exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`${listingPath}$`))
  await expect(page.getByRole('heading', { name: listing.title, level: 1 })).toBeVisible()
  const details = page.getByRole('region', { name: 'Recruiting details' })
  for (const value of [listing.roles, listing.gateway, listing.language, listing.activity, listing.loot_split]) {
    await expect(details.getByText(value)).toBeVisible()
  }
  await expect(details).not.toContainText(listing.schedule)
  await expect(details).not.toContainText(/play times/i)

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

test('switching games isolates same-name Finder leagues and preserves PoE2 share links', async ({ page }) => {
  await page.route('**/functions/v1/poe-public-leagues', route => {
    const body = route.request().postDataJSON()
    if (body?.purpose !== 'party-finder') return route.fallback()
    return route.fulfill({ json: {
      leagues: [{ id: 'Standard', is_private: false }],
      suggested_league: null,
    } })
  })
  await page.route('**/rest/v1/rpc/list_party_finder_listings', route => {
    const { p_game = 'poe1', p_league } = route.request().postDataJSON()
    expect(p_league).toBe('Standard')
    return route.fulfill({ json: p_game === 'poe2' ? [poe2Listing] : [standardListing] })
  })
  await page.route('**/rest/v1/rpc/get_party_finder_listing', route => {
    expect(route.request().postDataJSON()).toEqual({ p_listing_id: poe2Listing.id })
    return route.fulfill({ json: poe2Listing })
  })
  await page.goto('/party-finder')
  await expect(page.getByRole('link', { name: standardListing.title, exact: true })).toBeVisible()
  await page.getByRole('button', { name: /\bGame$/ }).click()
  await page.getByRole('option', { name: 'Path of Exile 2', exact: true }).click()
  const poe2Link = page.getByRole('link', { name: poe2Listing.title, exact: true })
  await expect(poe2Link).toBeVisible()
  await expect(page.getByRole('link', { name: standardListing.title, exact: true })).toHaveCount(0)
  await expect(leaguePicker(page)).toContainText('Standard')
  await expect(page.getByRole('button', { name: /\bGame$/ })).toContainText('Path of Exile 2')
  await expect(page.getByRole('button', { name: /\bGame$/ })).toBeFocused()
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  await poe2Link.click()
  await expect(page).toHaveURL(`/party-finder/${poe2Listing.id}`)
  await expect(page.getByText('PoE2 · Standard', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy listing link' })).toBeVisible()
  await page.getByRole('link', { name: 'Find a party', exact: true }).click()
  await expect(page).toHaveURL('/party-finder?game=poe2')
  await expect(poe2Link).toBeFocused()
  await page.goto(`/party-finder/${poe2Listing.id}`)
  await expect(page.getByRole('heading', { name: poe2Listing.title, level: 1 })).toBeVisible()
})

test('a PoE2 workspace can publish a public listing with its own roles', async ({ page }) => {
  const workspace = { ...standardWorkspace, id: groupId, game: 'poe2', name: 'Waystone Workspace' }
  await mockApp(page, 'poe1', [], { workspaces: [workspace] })
  await page.route('**/functions/v1/poe-public-leagues', route => {
    const body = route.request().postDataJSON()
    if (body?.purpose !== 'party-finder') return route.fallback()
    expect(body.game).toBe('poe2')
    return route.fulfill({ json: {
      leagues: [{ id: 'Standard', is_private: false }],
      suggested_league: null,
    } })
  })
  let published = false
  await page.route('**/rest/v1/rpc/my_party_finder_groups', route => {
    expect(route.request().postDataJSON()).toEqual({ p_game: 'poe2', p_league: 'Standard' })
    return route.fulfill({ json: [{
      ...workspace,
      is_private: false,
      listing: published ? poe2Listing : null,
      listing_id: published ? poe2Listing.id : null,
      listing_open: published,
    }] })
  })
  await page.route('**/rest/v1/rpc/publish_party_finder_listing_details', route => {
    expect(route.request().postDataJSON()).toEqual({
      p_group_id: groupId,
      p_title: poe2Listing.title,
      p_details: poe2Listing.details,
    })
    published = true
    return route.fulfill({ json: poe2Listing.id })
  })
  await page.goto('/dashboard/party-finder?view=recruitment')
  await expect(page.getByRole('button', { name: /\bGame$/ })).toContainText('Path of Exile 2')
  await page.getByRole('button', { name: 'Post a listing' }).click()
  const name = page.getByRole('textbox', { name: 'Public listing name' })
  const editor = editorFor(page, name)
  await editor.getByRole('button', { name: openRoles }).click()
  await expect(page.getByRole('option', { name: 'Map clear', exact: true })).toBeVisible()
  await expect(page.getByRole('option', { name: 'Aurabot', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('option', { name: 'Map clear', exact: true })).not.toBeVisible()
  await fillListing(page, name, poe2Listing.title, ['Map clear', 'Debuff support'])
  await expect(name).toHaveValue(poe2Listing.title)
  await editor.getByRole('button', { name: 'Publish for seven days' }).click()
  await expect(page.getByText('Listing published.', { exact: true })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Copy listing link' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Discord/ })).toHaveCount(0)
})

for (const surface of ['public', 'workspace'] as const) {
  test(`returning from a ${surface} listing restores the league, facets, scroll and focused result`, async ({ page }) => {
    const workspace = surface === 'workspace'
    const finderPath = workspace ? '/dashboard/party-finder' : '/party-finder'
    if (workspace) await mockApp(page, 'poe1', [], { workspaces: [covensWorkspace] })
    const manyListings = Array.from({ length: 14 }, (_, index) => ({
      ...standardListing,
      title: `Standard map party ${index + 1}`,
      id: `550e8400-e29b-41d4-a716-${String(index + 11).padStart(12, '0')}`,
    }))
    const selected = manyListings.at(-1)!
    await page.route('**/rest/v1/rpc/list_party_finder_listings', route =>
      route.fulfill({ json: route.request().postDataJSON().p_league === 'Standard' ? manyListings : [listing] }),
    )
    await page.route('**/rest/v1/rpc/get_party_finder_listing', route => route.fulfill({ json: selected }))
    await page.goto(finderPath)
    if (workspace) {
      const finderTabs = page.getByRole('navigation', { name: 'Finder', exact: true })
      await finderTabs.getByRole('link', { name: 'Recruitment' }).click()
      await expect(page).toHaveURL(`${finderPath}?view=recruitment`)
      await expect(page.getByRole('heading', { name: 'Recruitment', level: 1 })).toBeVisible()
      await finderTabs.getByRole('link', { name: 'Browse parties' }).click()
    }
    await leaguePicker(page).click()
    await page.getByRole('option', { name: 'Standard', exact: true }).click()
    await page.getByRole('button', { name: /\bRole$/ }).click()
    await page.getByRole('option', { name: 'Aurabot', exact: true }).click()
    const search = page.getByRole('searchbox', { name: 'Filter listings' })
    await search.fill('Amsterdam')
    const result = page.getByRole('link', { name: selected.title, exact: true })
    await result.scrollIntoViewIfNeeded()
    const scrollPosition = () => workspace
      ? page.locator('.workspace-reading').evaluate(element => element.scrollTop)
      : page.evaluate(() => window.scrollY)
    const scroll = await scrollPosition()
    expect(scroll).toBeGreaterThan(0)
    for (const useBoardLink of [true, false]) {
      await result.click()
      await expect(page).toHaveURL(`${finderPath}/${selected.id}`)
      await expect(page.getByRole('heading', { name: selected.title })).toBeVisible()
      if (workspace) {
        await expect(page.getByRole('main')).toHaveCount(1)
        await expect(page.getByRole('navigation', { name: 'Primary dashboard' })).toBeVisible()
      }
      if (useBoardLink) await page.getByRole('main').getByRole('link', { name: 'Find a party', exact: true }).click()
      else await page.goBack()
      await expect(leaguePicker(page)).toContainText('Standard')
      await expect(search).toHaveValue('Amsterdam')
      await expect(page.getByRole('button', { name: /\bRole$/ })).toContainText('Aurabot')
      await expect(result).toBeFocused()
      await expect.poll(scrollPosition).toBe(scroll)
    }
  })
}

test('an eligible founder can open and explicitly publish a public listing', async ({ page }) => {
  await mockApp(page, 'poe1', [], { workspaces: [covensWorkspace] })
  let published: typeof publicDetails | null = null
  let canPublish = false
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
    if (!canPublish) return route.fulfill({ status: 503, json: { message: 'Fixture posting unavailable' } })
    published = expected
    return route.fulfill({ json: listing.id })
  })

  await page.goto('/party-finder')
  await expect(page.getByText('No parties recruiting yet', { exact: true })).toBeVisible()
  await expect(leaguePicker(page)).toContainText(listing.league)
  await page.getByRole('link', { name: 'Post a listing', exact: true }).click()
  const publicName = page.getByRole('textbox', { name: 'Public listing name' })
  await expect(publicName).toBeVisible()
  await expect(publicName).toBeFocused()
  await expect(publicName).toHaveValue('')
  expect(published).toBeNull()
  const editor = editorFor(page, publicName)
  const roles = editor.getByRole('button', { name: openRoles })
  await expect(roles).toHaveText('Choose roles')
  await roles.press('Enter')
  const roleOptions = page.getByRole('listbox')
  await expect(roleOptions).toBeVisible()
  await expect(roleOptions).toHaveAttribute('aria-multiselectable', 'true')
  await expect(roleOptions.getByRole('group')).toHaveCount(0)
  await expect(roleOptions.getByRole('option')).toHaveCount(11)
  for (const label of ['Map clear', 'Boss DPS', 'Link support', 'Debuff support', 'Mine support']) {
    await expect(roleOptions.getByRole('option', { name: label, exact: true })).toHaveCount(0)
  }
  await page.keyboard.press('Escape')
  await expect(roles).toBeFocused()
  const roleLabels = ['Carry', 'Aurabot', 'Culler', 'Crybot']
  await fillListing(page, publicName, listing.title, roleLabels)
  const formattedRoles = 'Carry, Aurabot, Culler, Crybot'
  await expect(roles).toHaveText(formattedRoles)
  await expect(editor.getByRole('textbox', { name: /\bother\b/i })).toHaveValue('')
  await expect(editor).not.toContainText(/play times|time zone/i)
  await roles.click()
  for (const label of roleLabels) {
    await expect(roleOptions.getByRole('option', { name: label, exact: true, selected: true })).toBeVisible()
  }
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(violations.filter(item => item.impact === 'serious' || item.impact === 'critical')).toEqual([])
  await page.keyboard.press('Escape')
  await editor.getByRole('button', { name: 'Publish for seven days' }).click()
  await expect(page.getByRole('alert')).toHaveText('Fixture posting unavailable')
  await expect(publicName).toHaveValue(listing.title)
  await expect(roles).toHaveText(formattedRoles)
  canPublish = true
  await editor.getByRole('button', { name: 'Publish for seven days' }).click()
  await expect(page.getByText('Listing published.', { exact: true })).toBeFocused()
  await expect(page.getByText(/^Live · Expires/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy Discord post' })).toBeVisible()
  await expect(page.locator('[role="img"][aria-labelledby]')).toHaveCount(0)
  await page.getByRole('link', { name: 'Browse parties' }).click()
  const card = page.getByRole('article').filter({ has: page.getByRole('link', { name: listing.title }) })
  await expect(card.getByText(formattedRoles, { exact: true })).toBeVisible()
  await expect(card).not.toContainText(/play times|flexible/i)
  expect(published).toEqual(publicDetails)
  await page.locator('header').getByRole('link', { name: 'Manage listing', exact: true }).click()
  await expect(publicName).toBeFocused()
  await expect(publicName).toHaveValue(listing.title)
  await expect(editor).not.toContainText(/play times|time zone/i)
  await expect(roles).toHaveText(formattedRoles)
  await editor.getByRole('textbox', { name: /\bother\b/i }).fill(updatedOther)
  await page.getByRole('button', { name: 'Save and renew' }).click()
  await expect(page.getByText('Listing renewed.', { exact: true })).toBeFocused()
  expect(published).toEqual({ ...publicDetails, other: updatedOther })
})

test('managing an older listing carries its free text into Other', async ({ page }) => {
  await mockApp(page, 'poe1', [], { workspaces: [covensWorkspace] })
  await page.route('**/rest/v1/rpc/my_party_finder_groups', route => route.fulfill({ json: [{
    id: groupId, name: 'Fixture public party', league: listing.league, is_private: false,
    listing: { ...listing, details: null }, listing_id: listing.id, listing_open: true,
  }] }))

  await page.goto('/party-finder')
  await page.locator('header').getByRole('link', { name: 'Manage listing', exact: true }).click()
  const publicName = page.getByRole('textbox', { name: /^Public listing name\*?$/ })
  await expect(publicName).toHaveValue(listing.title)
  const editor = editorFor(page, publicName)
  await expect(editor).not.toContainText(/play times|time zone/i)
  await editor.getByRole('button', { name: openRoles }).click()
  await expect(page.getByRole('option', { name: listing.roles, exact: true, selected: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(editor.getByRole('button', { name: /\bregion\b/i })).toContainText('Europe')
  await expect(editor.getByRole('button', { name: /\blanguage\b/i })).toContainText(listing.language)
  const other = await editor.getByRole('textbox', { name: /\bother\b/i }).inputValue()
  for (const value of [listing.gateway, listing.activity, listing.loot_split]) {
    expect(other).toContain(value)
  }
  expect(other).not.toContain(listing.schedule)
})

test('renewing preserves existing roles and saved schedules without showing scheduling fields', async ({ page }) => {
  const saved = {
    ...publicDetails,
    roles: ['carry', 'mapper', 'bosser', 'link_support', 'debuff_support', 'mine_support'],
    play_times: [
      { days: [5], start: '15:00', end: '17:00' },
      { days: [5, 6], start: '22:30', end: '01:00' },
    ],
    time_zone: 'Europe/Copenhagen',
  }
  await mockApp(page, 'poe1', [], { workspaces: [covensWorkspace] })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (post: string) => { sessionStorage.setItem('test:copied-finder-listing', post) },
      },
    })
  })
  await page.route('**/rest/v1/rpc/my_party_finder_groups', route => route.fulfill({ json: [{
    id: groupId, name: 'Fixture public party', league: listing.league, is_private: false,
    listing: { ...listing, details: saved }, listing_id: listing.id, listing_open: true,
  }] }))
  await page.route('**/rest/v1/rpc/list_party_finder_listings', route =>
    route.fulfill({ json: [{ ...listing, details: saved }] }),
  )
  await page.route('**/rest/v1/rpc/get_party_finder_listing', route =>
    route.fulfill({ json: { ...listing, details: saved } }),
  )
  await page.route('**/rest/v1/rpc/publish_party_finder_listing_details', route =>
    route.fulfill({ json: listing.id }),
  )
  await page.goto('/party-finder')
  const card = page.getByRole('article').filter({ has: page.getByRole('link', { name: listing.title }) })
  const retainedRoles = ['Map clear', 'Boss DPS', 'Link support', 'Debuff support', 'Mine support']
  for (const role of retainedRoles) await expect(card).toContainText(role)
  const savedSchedule = /play times|22:30|Europe\/Copenhagen/i
  await expect(card).not.toContainText(savedSchedule)
  await page.locator('header').getByRole('link', { name: 'Manage listing', exact: true }).click()
  const name = page.getByRole('textbox', { name: 'Public listing name' })
  await expect(name).toHaveValue(listing.title)
  const editor = editorFor(page, name)
  for (const role of retainedRoles) {
    await expect(editor.getByRole('button', { name: `Remove ${role}`, exact: true })).toBeVisible()
  }
  await expect(editor).not.toContainText(/play times|time zone/i)
  const renewal = page.waitForRequest('**/rest/v1/rpc/publish_party_finder_listing_details')
  await page.getByRole('button', { name: 'Save and renew' }).click()
  expect((await renewal).postDataJSON()).toEqual({
    p_group_id: groupId,
    p_title: listing.title,
    p_details: saved,
  })

  await page.getByRole('link', { name: 'View public listing' }).click()
  const details = page.getByRole('region', { name: 'Recruiting details' })
  await expect(details.getByText('Open roles')).toBeVisible()
  await expect(details).not.toContainText(savedSchedule)
  await page.getByRole('button', { name: 'Copy Discord post' }).click()
  await expect(page.getByText('Discord post copied.')).toBeVisible()
  const copied = await page.evaluate(() => sessionStorage.getItem('test:copied-finder-listing'))
  expect(copied).toContain('Open roles: Carry, Map clear')
  expect(copied).not.toMatch(savedSchedule)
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
  await page.locator('header').getByRole('link', { name: 'Post a listing', exact: true }).click()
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
  const post = page.locator('header').getByRole('link', { name: 'Post a listing', exact: true })
  await expect(post).toBeInViewport()
  await post.click()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => document.documentElement.clientWidth),
  )
  const privateName = page.getByRole('textbox', { name: /^Listing name\*?$/ })
  await fillListing(page, privateName, privateListing.title, ['Carry', 'Aurabot'], privateDetails.other)
  const editor = editorFor(page, privateName)
  await expect(editor.getByRole('button', { name: openRoles })).toHaveText('Carry, Aurabot')
  await expect(editor).not.toContainText(/play times|time zone/i)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => document.documentElement.clientWidth),
  )

  await editor.getByRole('button', { name: 'Publish for seven days' }).click()
  await expect(page.getByText('Listing published.', { exact: true })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Copy listing link' })).toBeVisible()
  await page.getByRole('link', { name: 'Browse parties' }).click()
  const card = page.getByRole('article').filter({ has: page.getByRole('link', { name: privateListing.title }) })
  await expect(card).toContainText('Carry, Aurabot')
  await expect(card).not.toContainText(/play times|flexible/i)
  const manage = page.locator('header').getByRole('link', { name: 'Manage listing', exact: true })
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
  await expect(page.getByRole('link', { name: 'Post a listing', exact: true })).toHaveCount(0)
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

test('a listing organizer opens their card by keyboard and sees management details', async ({ page }) => {
  await mockApp(page, 'poe1', [], { workspaces: [privateWorkspace] })
  const accountVerified = await mockPrivateLeagueOptions(page)
  let releaseLookup: () => void = () => {}
  const lookupPending = new Promise<void>(resolve => { releaseLookup = resolve })
  await page.route('**/rest/v1/rpc/list_party_finder_listings', route =>
    route.fulfill({ json: [privateListing] }),
  )
  await page.route('**/rest/v1/rpc/get_party_finder_listing', route => {
    expect(route.request().postDataJSON()).toEqual({ p_listing_id: privateListing.id })
    expect(accountVerified()).toBe(true)
    return route.fulfill({ json: { ...privateListing, details: privateDetails, viewer_is_party_member: true } })
  })
  await page.route('**/rest/v1/rpc/my_party_finder_groups', async route => {
    expect(route.request().postDataJSON()).toEqual({ p_league: privateListing.league })
    if (new URL(page.url()).pathname === privateListingPath) await lookupPending
    return route.fulfill({ json: [{
      id: groupId,
      name: privateWorkspace.name,
      league: privateListing.league,
      is_private: true,
      listing: { ...privateListing, details: privateDetails },
      listing_id: privateListing.id,
      listing_open: true,
    }] })
  })

  await page.goto('/party-finder')
  const card = page.getByRole('link', { name: privateListing.title, exact: true })
  await card.focus()
  await expect(card).toBeFocused()
  const apply = page.getByRole('button', { name: 'Send application' })
  try {
    const lookup = page.waitForRequest(request =>
      request.url().endsWith('/my_party_finder_groups') && new URL(page.url()).pathname === privateListingPath,
    )
    await card.press('Enter')
    await expect(page).toHaveURL(new RegExp(`${privateListingPath}$`))
    await lookup
    await expect(page.getByRole('heading', { name: privateListing.title, level: 1 })).toBeVisible()
    await expect(apply).toHaveCount(0)
  } finally {
    releaseLookup()
  }
  await expect(page.getByRole('heading', { name: 'You manage this listing' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'View Finder activity' })).toHaveAttribute('href', '/party-finder?view=recruitment')
  await expect(apply).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Your role, availability, and farming experience' })).toHaveCount(0)
})

test('a signed-in player with league access can apply from a private link without a workspace', async ({ page }) => {
  await seedSignedIn(page, null)
  const accountVerified = await mockPrivateLeagueOptions(page)
  let application: Record<string, unknown> | null = null
  await page.route('**/rest/v1/rpc/get_party_finder_listing', route => {
    expect(route.request().postDataJSON()).toEqual({ p_listing_id: privateListing.id })
    expect(accountVerified()).toBe(true)
    return route.fulfill({ json: { ...privateListing, details: privateDetails, viewer_is_party_member: false } })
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
  await expect(page.getByText('Application sent.', { exact: true })).toBeFocused()
  await expect(page.locator('[role="img"][aria-labelledby]')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'View your application' })).toBeVisible()
  await page.getByRole('link', { name: 'View your application' }).click()
  await expect(page.getByRole('heading', { name: privateListing.title })).toBeFocused()
  await expect(page.getByText('Awaiting response')).toBeVisible()
})

test('members of a recruiting party see their membership instead of an application form', async ({ page }) => {
  await seedSignedIn(page)
  await page.route('**/rest/v1/rpc/get_party_finder_listing', route =>
    route.fulfill({ json: { ...listing, viewer_is_party_member: true } }),
  )
  await page.goto(listingPath)
  await expect(page.getByText('You’re already a member of this party.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Send application' })).toHaveCount(0)
})

test('recruitment keeps confirmations and outcomes on the listing and the selected application', async ({ page }) => {
  await mockApp(page, 'poe1', [], { workspaces: [covensWorkspace] })
  const applicant = {
    id: 'fixture-received', listing_id: listing.id, title: listing.title, league: listing.league,
    is_private: false, note: 'Carry, evenings in Europe.', status: 'pending', is_applicant: false,
    contact_name: null, trial_played: false, played_again: false,
  }
  let closed = false
  await page.route('**/rest/v1/rpc/my_party_finder_groups', route => route.fulfill({ json: [{
    id: groupId, name: 'Fixture public party', league: listing.league, is_private: false,
    listing, listing_id: listing.id, listing_open: !closed,
  }] }))
  await page.route('**/rest/v1/rpc/my_party_finder_applications', route => route.fulfill({ json: [applicant] }))
  await page.route('**/rest/v1/rpc/decide_party_finder_application', route => {
    expect(route.request().postDataJSON()).toEqual({ p_application_id: applicant.id, p_action: 'declined' })
    applicant.status = 'declined'
    return route.fulfill({ status: 204 })
  })
  await page.route('**/rest/v1/rpc/close_party_finder_listing', route => {
    expect(route.request().postDataJSON()).toEqual({ p_listing_id: listing.id })
    closed = true
    return route.fulfill({ status: 204 })
  })
  await page.goto('/party-finder?view=recruitment')
  await expect(page.getByText('You haven’t sent any applications.')).toBeVisible()
  await page.getByRole('link', { name: 'Received', exact: true }).click()
  const application = page.getByRole('article').filter({ hasText: applicant.note })
  await application.getByRole('button', { name: 'Decline', exact: true }).click()
  await expect(application.getByRole('button', { name: 'Confirm decline' })).toBeFocused()
  expect(applicant.status).toBe('pending')
  await application.getByRole('button', { name: 'Cancel' }).click()
  await expect(application.getByRole('button', { name: 'Decline', exact: true })).toBeFocused()
  await application.getByRole('button', { name: 'Decline', exact: true }).click()
  await application.getByRole('button', { name: 'Confirm decline' }).click()
  await expect(application.getByText('Application declined.')).toBeFocused()
  await page.getByRole('button', { name: 'Close listing', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Confirm close' })).toBeFocused()
  expect(closed).toBe(false)
  await page.getByRole('button', { name: 'Confirm close' }).click()
  await expect(page.getByText('Listing closed.')).toBeFocused()
  await expect(page.getByRole('button', { name: 'Copy Discord post' })).toHaveCount(0)
})
