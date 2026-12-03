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

const openRoles = /\bopen roles\b/i

async function dismissListingOptions(page: Page, editor: Locator, field: RegExp) {
  if (await editor.getByRole('button', { name: field }).getAttribute('aria-expanded') === 'true') {
    await page.keyboard.press('Escape')
  }
}

function playDay(editor: Locator, day: string) {
  return editor.getByRole('button', { name: new RegExp(`^${day}(, configured)?$`) })
}

async function setPlayTime(page: Page, editor: Locator, start: string, end: string) {
  await chooseListingOption(page, editor, /\bstart time\b/i, start)
  await chooseListingOption(page, editor, /\bend time\b/i, end)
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
  await expect(page.getByRole('link', { name: listing.title })).toBeVisible()
  await expect(page.getByRole('button', { name: /^(Post a listing|Manage listing)$/ })).toHaveCount(0)
  const search = page.getByRole('searchbox', { name: 'Filter listings' })
  await search.fill('No matching gateway')
  await expect(page.getByText('No listings match your search.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(search).toHaveValue('')
  await search.fill('Amsterdam')
  await page.getByRole('link', { name: listing.title, exact: true })
    .getByText(listing.gateway, { exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`${listingPath}$`))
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
  const schedule = editor.getByRole('group', { name: 'Play times' })
  const flexible = schedule.getByRole('switch', { name: 'Flexible' })
  const timeZone = schedule.getByRole('button', { name: /\btime zone\b/i })
  const publish = editor.getByRole('button', { name: 'Publish for seven days' })
  await expect(flexible).toBeChecked()
  await expect(timeZone).toBeHidden()
  await flexible.press('Space')
  await expect(flexible).not.toBeChecked()
  await publish.click()
  expect(published).toBeNull()
  await expect(schedule.getByRole('alert')).toHaveText('Set hours for at least one weekday or turn on Flexible.')
  await chooseListingOption(page, schedule, /\btime zone\b/i, privateDetails.time_zone)
  await setPlayTime(page, schedule, '18:00', '21:00')
  await expect(playDay(schedule, 'Monday')).toHaveAccessibleName('Monday, configured')
  await flexible.press('Space')
  await expect(flexible).toBeChecked()
  await expect(timeZone).toBeHidden()
  await expect(schedule.getByRole('alert')).toHaveCount(0)
  await roles.click()
  for (const label of roleLabels) {
    await expect(roleOptions.getByRole('option', { name: label, exact: true, selected: true })).toBeVisible()
  }
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(violations.filter(item => item.impact === 'serious' || item.impact === 'critical')).toEqual([])
  await page.keyboard.press('Escape')
  await publish.click()
  const card = page.getByRole('article').filter({ has: page.getByRole('link', { name: listing.title }) })
  await expect(card.getByText(formattedRoles, { exact: true })).toBeVisible()
  await expect(card).toContainText('Flexible')
  expect(published).toEqual(publicDetails)
  await page.locator('header').getByRole('button', { name: 'Manage listing', exact: true }).click()
  await expect(publicName).toBeFocused()
  await expect(publicName).toHaveValue(listing.title)
  await expect(flexible).toBeChecked()
  await expect(timeZone).toBeHidden()
  await expect(roles).toHaveText(formattedRoles)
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
  await expect(editor.getByRole('switch', { name: 'Flexible' })).toBeChecked()
  await editor.getByRole('button', { name: openRoles }).click()
  await expect(page.getByRole('option', { name: listing.roles, exact: true, selected: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(editor.getByRole('button', { name: /\bregion\b/i })).toContainText('Europe')
  await expect(editor.getByRole('button', { name: /\blanguage\b/i })).toContainText(listing.language)
  const other = await editor.getByRole('textbox', { name: /\bother\b/i }).inputValue()
  for (const value of [listing.schedule, listing.gateway, listing.activity, listing.loot_split]) {
    expect(other).toContain(value)
  }
})

test('renewing preserves existing roles and multiple windows on the same day', async ({ page }) => {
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
  await page.route('**/rest/v1/rpc/my_party_finder_groups', route => route.fulfill({ json: [{
    id: groupId, name: 'Fixture public party', league: listing.league, is_private: false,
    listing: { ...listing, details: saved }, listing_id: listing.id, listing_open: true,
  }] }))
  await page.route('**/rest/v1/rpc/list_party_finder_listings', route =>
    route.fulfill({ json: [{ ...listing, details: saved }] }),
  )
  await page.route('**/rest/v1/rpc/publish_party_finder_listing_details', route =>
    route.fulfill({ json: listing.id }),
  )
  await page.goto('/party-finder')
  const card = page.getByRole('article').filter({ has: page.getByRole('link', { name: listing.title }) })
  const retainedRoles = ['Map clear', 'Boss DPS', 'Link support', 'Debuff support', 'Mine support']
  for (const role of retainedRoles) await expect(card).toContainText(role)
  await page.locator('header').getByRole('button', { name: 'Manage listing', exact: true }).click()
  const name = page.getByRole('textbox', { name: 'Public listing name' })
  await expect(name).toHaveValue(listing.title)
  const editor = editorFor(page, name)
  for (const role of retainedRoles) {
    await expect(editor.getByRole('button', { name: `Remove ${role}`, exact: true })).toBeVisible()
  }
  const schedule = editor.getByRole('group', { name: 'Play times' })
  await expect(schedule.getByRole('switch', { name: 'Flexible' })).not.toBeChecked()
  const start = schedule.getByRole('button', { name: /\bstart time\b/i })
  const end = schedule.getByRole('button', { name: /\bend time\b/i })
  await expect(playDay(schedule, 'Friday')).toHaveAttribute('aria-pressed', 'true')
  await expect(playDay(schedule, 'Friday')).toHaveAccessibleName('Friday, configured')
  await expect(playDay(schedule, 'Saturday')).toHaveAccessibleName('Saturday, configured')
  await expect(start).toHaveText([/15:00/, /22:30/])
  await expect(end).toHaveText([/17:00/, /01:00/])
  await playDay(schedule, 'Saturday').click()
  await expect(start).toContainText('22:30')
  await expect(end).toContainText('01:00')
  const renewal = page.waitForRequest('**/rest/v1/rpc/publish_party_finder_listing_details')
  await page.getByRole('button', { name: 'Save and renew' }).click()
  expect((await renewal).postDataJSON()).toEqual({
    p_group_id: groupId,
    p_title: listing.title,
    p_details: saved,
  })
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
  await fillListing(page, privateName, privateListing.title, ['Carry', 'Aurabot'], privateDetails.other)
  const editor = editorFor(page, privateName)
  await expect(editor.getByRole('button', { name: openRoles })).toHaveText('Carry, Aurabot')
  const schedule = editor.getByRole('group', { name: 'Play times' })
  const flexible = schedule.getByRole('switch', { name: 'Flexible' })
  const friday = playDay(schedule, 'Friday')
  const saturday = playDay(schedule, 'Saturday')
  const sunday = playDay(schedule, 'Sunday')
  const publish = page.getByRole('button', { name: 'Publish for seven days' })
  const configuredCheck = 'svg.lucide-check'
  const start = schedule.getByRole('button', { name: /\bstart time\b/i })
  const end = schedule.getByRole('button', { name: /\bend time\b/i })
  const timeZone = schedule.getByRole('button', { name: /\btime zone\b/i })
  const overnight = schedule.getByText('Ends the next day.')
  const [window] = privateDetails.play_times
  await expect(flexible).toBeChecked()
  await expect(start).toBeHidden()
  await expect(friday).toBeHidden()
  await flexible.press('Space')
  await expect(flexible).not.toBeChecked()
  await chooseListingOption(page, schedule, /\btime zone\b/i, privateDetails.time_zone)

  await friday.click()
  await expect(friday).toHaveAttribute('aria-pressed', 'true')
  await expect(friday).toHaveAccessibleName('Friday')
  await setPlayTime(page, schedule, window.start, window.end)
  await expect(friday).toHaveAccessibleName('Friday, configured')
  await expect(friday.locator(configuredCheck)).toBeVisible()
  await expect(overnight).toBeVisible()
  await flexible.press('Space')
  await expect(timeZone).toBeHidden()
  await expect(start).toBeHidden()
  await flexible.press('Space')
  await expect(friday).toHaveAccessibleName('Friday, configured')
  await expect(friday).toHaveAttribute('aria-pressed', 'true')
  await expect(start).toContainText(window.start)
  await expect(end).toContainText(window.end)
  await expect(timeZone).toContainText(privateDetails.time_zone)

  await saturday.click()
  await expect(friday).toHaveAttribute('aria-pressed', 'false')
  await expect(friday).toHaveAccessibleName('Friday, configured')
  await expect(saturday).toHaveAccessibleName('Saturday')
  await expect(saturday.locator(configuredCheck)).toHaveCount(0)
  await expect(start).not.toContainText(window.start)
  await expect(end).not.toContainText(window.end)
  await expect(overnight).toHaveCount(0)
  await setPlayTime(page, schedule, '18:00', '21:00')
  await expect(saturday).toHaveAccessibleName('Saturday, configured')

  await friday.click()
  await expect(start).toContainText(window.start)
  await expect(end).toContainText(window.end)
  await expect(overnight).toBeVisible()
  await expect(timeZone).toContainText(privateDetails.time_zone)

  await saturday.click()
  await schedule.getByRole('button', { name: /remove time slot/i }).click()
  await expect(saturday).toHaveAccessibleName('Saturday')
  await expect(saturday.locator(configuredCheck)).toHaveCount(0)
  await expect(start).not.toContainText('18:00')
  await expect(end).not.toContainText('21:00')
  await setPlayTime(page, schedule, window.start, window.end)
  await expect(saturday).toHaveAccessibleName('Saturday, configured')

  await sunday.click()
  await chooseListingOption(page, schedule, /\bstart time\b/i, '15:00')
  await expect(sunday).toHaveAccessibleName('Sunday')
  await friday.click()
  await publish.click()
  expect(published).toBe(false)
  await expect(schedule.getByRole('alert')).toHaveText('Choose different start and end times for each time slot.')
  await expect(sunday).toHaveAttribute('aria-pressed', 'true')
  await expect(start).toContainText('15:00')
  await schedule.getByRole('button', { name: /remove time slot/i }).click()
  await expect(schedule.getByRole('alert')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => document.documentElement.clientWidth),
  )

  await publish.click()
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
    return route.fulfill({ json: { ...privateListing, details: privateDetails } })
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
  await expect(page.getByRole('link', { name: 'View Finder activity' })).toHaveAttribute('href', '/party-finder')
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
