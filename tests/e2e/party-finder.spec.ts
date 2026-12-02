import AxeBuilder from '@axe-core/playwright'
import { expect, seedSignedIn, test } from './fixture'
import { finderListing as listing } from './ui-data'

const listingPath = `/party-finder/${listing.id}`

test('anonymous players can filter listings and keep the deep link at sign-in', async ({ page }) => {
  await page.route('**/rest/v1/rpc/list_party_finder_listings', route => route.fulfill({ json: [listing] }))
  await page.route('**/rest/v1/rpc/get_party_finder_listing', route => route.fulfill({ json: listing }))
  await page.goto('/party-finder')
  await page.getByRole('searchbox', { name: 'Filter listings' }).fill('Amsterdam')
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
