import AxeBuilder from '@axe-core/playwright'
import { expect, groupId, seedSignedIn, test } from './fixture'
import { covensWorkspace, finderListing as listing, mockApp } from './ui-data'

const listingPath = `/party-finder/${listing.id}`

test('anonymous players can filter listings and keep the deep link at sign-in', async ({ page }) => {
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
  await expect(page.getByText('Saturday at 19:00 UTC')).toBeVisible()

  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(violations.filter(item => item.impact === 'serious' || item.impact === 'critical')).toEqual([])

  await page.getByRole('link', { name: 'Sign in with PoE to apply' }).click()
  const login = new URL(page.url())
  expect(login.pathname).toBe('/auth/login')
  expect(login.searchParams.get('next')).toBe(listingPath)
})

test('an eligible founder can open and explicitly publish a public listing', async ({ page }) => {
  await mockApp(page, 'poe1', [], { workspaces: [covensWorkspace] })
  let published = false
  await page.route('**/rest/v1/rpc/my_party_finder_groups', route => route.fulfill({ json: [{
    id: groupId, name: 'Private party name', listing: published ? listing : null,
    listing_id: published ? listing.id : null, listing_open: published,
  }] }))
  await page.route('**/rest/v1/rpc/list_party_finder_listings', route => route.fulfill({ json: published ? [listing] : [] }))
  await page.route('**/rest/v1/rpc/publish_party_finder_listing', route => {
    expect(route.request().postDataJSON()).toEqual({
      p_group_id: groupId, p_title: listing.title, p_roles: listing.roles,
      p_activity: listing.activity, p_schedule: listing.schedule, p_gateway: listing.gateway,
      p_language: listing.language, p_loot_split: listing.loot_split,
    })
    published = true
    return route.fulfill({ json: listing.id })
  })

  await page.goto('/party-finder')
  await expect(page.getByText('No parties recruiting yet', { exact: true })).toBeVisible()
  await expect(page.getByText(/PoE1.*Covens.*PC Softcore Trade/)).toBeVisible()
  await page.getByRole('button', { name: 'Post a listing', exact: true }).click()
  const publicName = page.getByRole('textbox', { name: 'Public listing name' })
  await expect(publicName).toBeVisible()
  await expect(publicName).toBeFocused()
  await expect(publicName).toHaveValue('')
  expect(published).toBe(false)
  await publicName.fill(listing.title)
  await page.getByLabel('Open roles').fill(listing.roles)
  await page.getByLabel('Farming activity and tier').fill(listing.activity)
  await page.getByLabel('Usual play times and time zone').fill(listing.schedule)
  await page.getByLabel('Gateway').fill(listing.gateway)
  await page.getByLabel('Language').fill(listing.language)
  await page.getByLabel('Loot split').fill(listing.loot_split)
  await page.getByRole('button', { name: 'Publish for seven days' }).click()
  await expect(page.getByRole('link', { name: listing.title })).toBeVisible()
  expect(published).toBe(true)
  await page.locator('header').getByRole('button', { name: 'Manage listing', exact: true }).click()
  await expect(publicName).toBeFocused()
  await expect(publicName).toHaveValue(listing.title)
  await expect(page.getByRole('button', { name: 'Save and renew' })).toBeVisible()
})

test('eligible organizers can start a listing from the header of a populated Finder', async ({ page }) => {
  await mockApp(page, 'poe1', [], { workspaces: [covensWorkspace] })
  await page.route('**/rest/v1/rpc/my_party_finder_groups', route => route.fulfill({ json: [{
    id: groupId, name: 'Private party name', listing: null, listing_id: null, listing_open: false,
  }] }))
  await page.route('**/rest/v1/rpc/list_party_finder_listings', route => route.fulfill({ json: [listing] }))

  await page.goto('/party-finder')
  await expect(page.getByRole('link', { name: listing.title })).toBeVisible()
  await page.locator('header').getByRole('button', { name: 'Post a listing', exact: true }).click()
  const publicName = page.getByRole('textbox', { name: 'Public listing name' })
  await expect(publicName).toBeFocused()
  await expect(publicName).toHaveValue('')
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

test('Finder explains when recruitment is unconfigured', async ({ page }) => {
  await mockApp(page)
  await page.route('**/rest/v1/rpc/get_party_finder_league', route => route.fulfill({ json: null }))
  await page.goto('/party-finder')
  await expect(page.getByText(/(?:recruitment|listings).*unavailable/i)).toBeVisible()
  await expect(page.getByText('No parties recruiting yet', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Post a listing', exact: true })).toHaveCount(0)
})

test('a signed-in player can apply without a workspace', async ({ page }) => {
  await seedSignedIn(page, null)
  let application: Record<string, unknown> | null = null
  await page.route('**/rest/v1/rpc/get_party_finder_listing', route => route.fulfill({ json: listing }))
  await page.route('**/rest/v1/rpc/my_party_finder_applications', route =>
    route.fulfill({ json: application ? [application] : [] }),
  )
  await page.route('**/rest/v1/rpc/apply_to_party_finder_listing', async route => {
    const body = route.request().postDataJSON()
    expect(body).toEqual({ p_listing_id: listing.id, p_note: 'Aura support on weekends.' })
    application = {
      id: 'fixture-application',
      listing_id: listing.id,
      note: body.p_note,
      status: 'pending',
      is_applicant: true,
      title: listing.title,
      contact_name: null,
    }
    await route.fulfill({ status: 204 })
  })

  await page.goto(`/auth/login?next=${encodeURIComponent(listingPath)}`)
  await expect(page).toHaveURL(new RegExp(`/party-finder/${listing.id}$`))
  await page.getByLabel('Your role, availability, and farming experience').fill('Aura support on weekends.')
  await page.getByRole('button', { name: 'Send application' }).click()
  await expect(page.getByRole('link', { name: 'View your application' })).toBeVisible()
  await page.getByRole('link', { name: 'View your application' }).click()
  await expect(page.getByText('Sent · pending')).toBeVisible()
})
