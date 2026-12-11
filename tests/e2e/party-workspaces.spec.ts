import type { Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from './fixture'
import { covensWorkspace, mockApp, standardWorkspace } from './ui-data'

const eligibilityRpc = '**/rest/v1/rpc/my_workspaces_are_single_member'
const prompt = (page: Page) => page.getByText('Looking for teammates?', { exact: true })
const switcher = (page: Page) => page.getByRole('button', { name: /switch group/i })

for (const workspaces of [[covensWorkspace], [covensWorkspace, standardWorkspace]]) {
  test(`Today invites a player with ${workspaces.length} one-member workspace(s) to find teammates`, async ({ page }) => {
    await mockApp(page, 'poe1', [], { workspaces })
    let resolveEligibility!: () => void
    const eligibility = new Promise<void>(resolve => { resolveEligibility = resolve })
    const eligibilityCalls: Array<{ authorization?: string; args: unknown }> = []
    await page.route(eligibilityRpc, async route => {
      eligibilityCalls.push({
        authorization: route.request().headers().authorization,
        args: route.request().postDataJSON(),
      })
      await eligibility
      return route.fulfill({ json: true })
    })

    await page.goto('/dashboard')
    await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
    await expect.poll(() => eligibilityCalls.length).toBe(1)
    await expect(prompt(page)).toHaveCount(0)
    resolveEligibility()
    await expect(prompt(page)).toBeVisible()
    const teammateActions = page.getByRole('complementary', { name: 'Looking for teammates?' })
    await expect(teammateActions.getByRole('link', { name: 'Find a party', exact: true })).toHaveAttribute('href', '/dashboard/party-finder')
    const runSummary = page.getByRole('region', { name: 'Run summary' })
    await expect(runSummary.getByRole('link', { name: 'Party runs', exact: true })).toHaveAttribute('href', '/dashboard/runs')
    expect(eligibilityCalls).toEqual([{ authorization: 'Bearer fixture-access', args: {} }])
  })
}

test('a teammate in another workspace hides the Today prompt on return', async ({ page }, testInfo) => {
  await mockApp(page, 'poe1', [], { workspaces: [covensWorkspace, standardWorkspace] })
  const memberCounts = { [covensWorkspace.id]: 1, [standardWorkspace.id]: 1 }
  await page.route(eligibilityRpc, route => route.fulfill({
    json: Object.values(memberCounts).every(count => count === 1),
  }))

  await page.goto('/dashboard')
  await expect(prompt(page)).toBeVisible()
  const nav = page.getByRole('navigation', { name: 'Primary dashboard' })
  if (testInfo.project.name === 'chromium-mobile') {
    await nav.getByRole('button', { name: 'Party', exact: true }).tap()
    await page.getByRole('menu', { name: 'Party' }).getByRole('menuitem', { name: 'Members' }).tap()
  } else {
    await nav.getByRole('group', { name: 'Party' }).getByRole('link', { name: 'Members' }).click()
  }
  await expect(page.getByRole('heading', { name: 'Members', level: 1 })).toBeVisible()
  memberCounts[standardWorkspace.id] = 2
  const refreshed = page.waitForResponse(response => response.url().endsWith('/my_workspaces_are_single_member'))
  await nav.getByRole('link', { name: 'Today', exact: true }).click()
  expect(await (await refreshed).json()).toBe(false)
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
  await expect(prompt(page)).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('link', { name: 'Find a party', exact: true })).toHaveCount(0)
})

test('Runs and Party navigation remain useful outside the Today prompt', async ({ page }, testInfo) => {
  await mockApp(page, 'poe1')
  await page.goto('/dashboard')
  await expect(prompt(page)).toBeVisible()
  const nav = page.getByRole('navigation', { name: 'Primary dashboard' })
  if (testInfo.project.name === 'chromium-mobile') {
    await nav.getByRole('button', { name: 'Runs', exact: true }).tap()
    await page.getByRole('menu', { name: 'Runs' }).getByRole('menuitem', { name: 'Party runs', exact: true }).tap()
  } else {
    await nav.getByRole('group', { name: 'Runs' }).getByRole('link', { name: 'Party runs', exact: true }).click()
  }
  await expect(page.getByRole('heading', { name: 'Party runs', level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Import log', exact: true })).toBeVisible()

  await switcher(page).click()
  await page.getByRole('menuitemradio', { name: 'PoE2 Fixture Party' }).click()
  await expect(page.getByRole('button', { name: 'Start timed run', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Import log', exact: true })).toHaveCount(0)
  await nav.getByRole('link', { name: 'Today', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
  await expect(prompt(page)).toBeVisible()
  await expect(page.getByRole('main').getByRole('link', { name: 'Party runs', exact: true })).toHaveAttribute('href', '/dashboard/runs')

  if (testInfo.project.name === 'chromium-mobile') {
    await nav.getByRole('button', { name: 'Runs', exact: true }).tap()
    await expect(page.getByRole('menu', { name: 'Runs' }).getByRole('menuitem', { name: 'Party runs', exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await nav.getByRole('button', { name: 'Party', exact: true }).tap()
    await page.getByRole('menu', { name: 'Party' }).getByRole('menuitem', { name: 'Find a party', exact: true }).tap()
  } else {
    await expect(nav.getByRole('link', { name: 'Party runs', exact: true })).toHaveAttribute('href', '/dashboard/runs')
    await nav.getByRole('group', { name: 'Party' }).getByRole('link', { name: 'Find a party', exact: true }).click()
  }
  await expect(page.getByRole('heading', { name: 'Find a party', level: 1 })).toBeVisible()
  await expect(page).toHaveURL(/\/dashboard\/party-finder\/?$/)
  await expect(page.getByRole('main')).toHaveCount(1)
  await expect(page.getByRole('banner')).toHaveCount(0)
  await expect(nav).toBeVisible()
  await expect(switcher(page)).toHaveAccessibleName(/PoE2 Fixture Party/)
  if (testInfo.project.name === 'chromium-mobile') {
    await nav.getByRole('button', { name: 'Party', exact: true }).tap()
    await expect(page.getByRole('menuitem', { name: 'Find a party', exact: true })).toHaveAttribute('aria-current', 'page')
  } else {
    await expect(nav.getByRole('link', { name: 'Find a party', exact: true })).toHaveAttribute('aria-current', 'page')
  }
})

for (const game of ['poe1', 'poe2'] as const) {
  test(`a founder can create a ${game} party and redeem an invitation through the party switcher`, async ({ page }) => {
    await mockApp(page, 'none')
    const founded = { ...covensWorkspace, name: 'First Party', game, league: game === 'poe2' ? 'Conquerors of Wraeclast' : covensWorkspace.league }
    const joined = { ...standardWorkspace, name: 'Joined Party', game }
    if (game === 'poe2') {
      await page.route('**/functions/v1/poe-public-leagues', route => {
        if (route.request().postDataJSON()?.game !== 'poe2') return route.fallback()
        return route.fulfill({ json: {
          source: 'poe-ninja-poe2-fallback',
          leagues: [founded.league, 'Standard', 'Early Access', 'HC Early Access'].map(id => ({ id, realm: 'poe2' })),
        } })
      })
    }
    let created = false
    let accepted = false
    await page.route('**/rest/v1/group_members?*', route => {
      if (!new URL(route.request().url()).searchParams.get('select')?.includes('group:groups')) return route.fallback()
      return route.fulfill({ json: [
        ...(created ? [{ role: 'admin', group: founded }] : []),
        ...(accepted ? [{ role: 'viewer', group: joined }] : []),
      ] })
    })
    await page.route('**/rest/v1/groups?*', route => {
      const party = new URL(route.request().url()).searchParams.get('id') === `eq.${joined.id}` ? joined : founded
      return route.fulfill({ json: { name: party.name, league: party.league, game: party.game } })
    })
    await page.route(eligibilityRpc, route => route.fulfill({ json: created && !accepted }))
    await page.route('**/rest/v1/rpc/create_group_with_owner', route => {
      expect(route.request().postDataJSON()).toMatchObject({ p_name: founded.name, p_game: game, p_league: founded.league, p_is_solo: false })
      created = true
      return route.fulfill({ json: founded })
    })
    await page.route('**/rest/v1/rpc/join_group_by_invite', route => {
      expect(route.request().postDataJSON()).toEqual({ p_invite_code: 'INVITED' })
      accepted = true
      return route.fulfill({ json: joined.id })
    })

    await page.goto('/dashboard')
    await page.getByRole('button', { name: 'Create a party', exact: true }).click()
    const create = page.getByRole('dialog', { name: 'Create a party' })
    await create.getByRole('textbox', { name: /party name/i }).fill(founded.name)
    if (game === 'poe2') {
      await create.getByRole('button', { name: /\bGame$/ }).click()
      await page.getByRole('option', { name: 'Path of Exile 2', exact: true }).click()
    }
    await create.getByRole('button', { name: /league/i }).click()
    if (game === 'poe2') {
      const current = page.getByRole('group', { name: 'Current', exact: true })
      const permanent = page.getByRole('group', { name: 'Permanent', exact: true })
      await expect(current.getByRole('option', { name: founded.league, exact: true })).toBeVisible()
      await expect(permanent.getByRole('option', { name: 'Early Access', exact: true })).toBeVisible()
      await expect(permanent.getByRole('option', { name: 'HC Early Access', exact: true })).toBeVisible()
    }
    await page.getByRole('option', { name: founded.league, exact: true }).click()
    await create.getByRole('button', { name: 'Create a party', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'First Party is ready' })).toBeFocused()
    await expect(page.getByText('Choose a character now, or set one later in Members.')).toBeVisible()
    await page.getByRole('button', { name: 'Choose later' }).click()
    await expect(switcher(page)).toHaveAccessibleName(new RegExp(`First Party, ${game === 'poe2' ? 'PoE2' : 'PoE1'} · ${founded.league}`))
    await expect(prompt(page)).toBeVisible()
    await expect(page.getByRole('complementary', { name: 'Looking for teammates?' })
      .getByRole('button', { name: 'Copy party invite code' })).toBeVisible()
    const { violations } = await new AxeBuilder({ page }).withRules(['role-img-alt']).analyze()
    expect(violations).toEqual([])

    await switcher(page).click()
    const menu = page.getByRole('menu', { name: /switch group/i })
    await expect(menu.getByRole('menuitemradio', { name: 'Create a party', exact: true })).toBeVisible()
    await expect(menu.getByRole('menuitemradio', { name: 'Find a party', exact: true })).toBeVisible()
    await menu.getByRole('menuitemradio', { name: 'Redeem invitation', exact: true }).click()
    const redeem = page.getByRole('dialog', { name: 'Redeem invitation' })
    await redeem.getByRole('textbox', { name: 'Invite Code' }).fill(' INVITED ')
    await redeem.getByRole('button', { name: 'Redeem invitation', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'You joined Joined Party' })).toBeFocused()
    await page.getByRole('button', { name: 'Choose later' }).click()
    await expect(switcher(page)).toHaveAccessibleName(/Joined Party/)
    await expect(prompt(page)).toHaveCount(0)
  })
}

for (const marketAvailable of [true, false]) {
  test(`PoE2 party creation keeps the league picker when ${marketAvailable ? 'the public league endpoint fails' : 'both league sources fail'}`, async ({ page }) => {
    await mockApp(page, 'none')
    const challengeLeague = 'Conquerors of Wraeclast'
    const party = {
      ...covensWorkspace,
      name: 'League Recovery Party',
      game: 'poe2',
      league: marketAvailable ? challengeLeague : 'Fixture Custom League',
    }
    await page.route('**/functions/v1/poe-public-leagues', route => {
      if (route.request().postDataJSON()?.game !== 'poe2') return route.fallback()
      return route.fulfill({ status: 503, json: { error: 'Public leagues unavailable' } })
    })
    await page.route('**/api/ninja/poe2/api/economy/leagues', route => {
      if (!marketAvailable) return route.fulfill({ status: 503, json: { error: 'Economy leagues unavailable' } })
      return route.fulfill({ json: [challengeLeague, `HC ${challengeLeague}`, 'Standard', 'Hardcore'].map(id => ({ id, name: id })) })
    })
    await page.route('**/rest/v1/groups?*', route => route.fulfill({ json: party }))
    const createCalls: unknown[] = []
    await page.route('**/rest/v1/rpc/create_group_with_owner', route => {
      createCalls.push(route.request().postDataJSON())
      return route.fulfill({ json: party })
    })

    await page.goto('/dashboard')
    await page.getByRole('button', { name: 'Create a party', exact: true }).click()
    const create = page.getByRole('dialog', { name: 'Create a party' })
    const selectGame = async (label: string) => {
      await create.getByRole('button', { name: /\bGame$/ }).click()
      await page.getByRole('option', { name: label, exact: true }).click()
    }
    const leaguePicker = create.getByRole('button', { name: /\bLeague$/ })
    await create.getByRole('textbox', { name: /party name/i }).fill(party.name)
    await selectGame('Path of Exile 2')
    await expect(create.getByText('League is required', { exact: true })).toHaveCount(0)
    await leaguePicker.click()
    const permanentLeagues = page.getByRole('group', { name: 'Permanent', exact: true })
    await expect(permanentLeagues.getByRole('option', { name: 'Standard', exact: true })).toBeVisible()
    await expect(permanentLeagues.getByRole('option', { name: 'Hardcore', exact: true })).toBeVisible()
    const customLeague = create.getByRole('textbox', { name: /league name/i })
    await expect(customLeague).toHaveCount(0)
    if (marketAvailable) {
      const currentLeagues = page.getByRole('group', { name: 'Current', exact: true })
      await currentLeagues.getByRole('option', { name: challengeLeague, exact: true }).click()
    } else {
      const otherLeague = page.getByRole('option', { name: /^Other league/ })
      await otherLeague.click()
      await customLeague.fill('Previous draft')
      await selectGame('Path of Exile 1')
      await expect(customLeague).toHaveCount(0)
      await selectGame('Path of Exile 2')
      await expect(customLeague).toHaveCount(0)
      await leaguePicker.click()
      await otherLeague.click()
      await expect(customLeague).toHaveValue('')
      await customLeague.fill(party.league)
    }
    await create.getByRole('button', { name: 'Create a party', exact: true }).click()
    await expect(page.getByRole('heading', { name: `${party.name} is ready` })).toBeVisible()
    expect(createCalls).toEqual([expect.objectContaining({ p_game: 'poe2', p_league: party.league })])
  })
}
