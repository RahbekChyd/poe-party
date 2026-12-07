import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect, groupId, test, userId } from './fixture'
import { covensWorkspace, mockApp, strategyId, strategyName } from './ui-data'

const week = '2026-12-07'
const closedWeek = '2026-11-16'
const board = { league: 'Covens', week_start: week, party_size: 2, map_tier: 16, activity: 'Essence farming' }
const listingId = '30000000-0000-0000-0000-000000000075'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

test('visitors see no scores before a ranking board is approved', async ({ page }) => {
  await mockApp(page, 'guest')
  let scoreReads = 0
  await page.route('**/rest/v1/rpc/list_party_run_ranking_boards', route => route.fulfill({ json: [] }))
  await page.route('**/rest/v1/rpc/list_party_run_public_rankings', route => {
    scoreReads++
    return route.fulfill({ json: [] })
  })

  await page.goto('/party-finder')
  await expect(page.getByRole('heading', { name: 'Find a party' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Weekly rankings' })).toHaveCount(0)
  await page.goto('/party-rankings')
  await expect(page.getByText('There are no published ranking boards yet.')).toBeVisible()
  expect(scoreReads).toBe(0)
})

test('a workspace publishes an alias and a visitor sees only aggregate rankings', async ({ page, context }, testInfo) => {
  await page.clock.setFixedTime(new Date('2026-12-11T21:00:00Z'))
  await mockApp(page, 'poe1', [covensWorkspace])
  const aliases = new Map([[closedWeek, 'Flint Veterans']])
  await page.route('**/rest/v1/rpc/get_party_run_weekly', route => route.fulfill({ json: {
    opted_in: true, maps: 24, sessions: 3, pending_session_ids: [], week_start: week,
    shared_this_week: true, shared_previous_week: true,
  } }))
  await page.route('**/rest/v1/rpc/get_party_run_ranking_entry', route => {
    const body = route.request().postDataJSON()
    return route.fulfill({ json: {
      can_publish: body.p_week_start === week, public_alias: aliases.get(body.p_week_start) ?? null,
      available_weeks: [week, ...aliases.keys()],
    } })
  })
  await page.route('**/rest/v1/rpc/set_party_run_ranking_entry', route => {
    const body = route.request().postDataJSON()
    expect([week, closedWeek]).toContain(body.p_week_start)
    expect(body).toEqual({
      p_group_id: groupId, p_week_start: body.p_week_start,
      p_public_alias: aliases.has(body.p_week_start) ? null : 'Copper Trail',
    })
    if (body.p_public_alias) aliases.set(body.p_week_start, body.p_public_alias)
    else aliases.delete(body.p_week_start)
    return route.fulfill({ json: null })
  })
  async function mockRankings(view: Page, guest = false) {
    await view.route('**/rest/v1/rpc/list_party_run_ranking_boards', route => route.fulfill({ json: [board] }))
    await view.route('**/rest/v1/rpc/list_party_run_public_rankings', route => {
      if (guest) expect(route.request().headers().authorization ?? '').not.toContain('fixture-access')
      expect(route.request().postDataJSON()).toEqual({
        p_league: board.league, p_week_start: week, p_party_size: 2, p_map_tier: 16, p_activity: board.activity,
      })
      const publicAlias = aliases.get(week)
      return route.fulfill({ json: [
        { public_alias: 'Moss and Flint', rank: 1, maps: 34, sessions: 4 },
        ...(publicAlias ? [{ public_alias: publicAlias, rank: 2, maps: 24, sessions: 3 }] : []),
        { public_alias: 'Strand Surveyors', rank: publicAlias ? 3 : 2, maps: 18, sessions: 2 },
      ] })
    })
  }
  await mockRankings(page)

  await page.goto('/dashboard/runs')
  const weekly = page.getByRole('region', { name: 'Weekly maps' })
  await weekly.getByRole('button', { name: 'Publish weekly totals' }).click()
  await weekly.getByRole('textbox', { name: 'Public alias' }).fill('Copper Trail')
  await weekly.screenshot({ path: testInfo.outputPath('publish-weekly-totals.png'), animations: 'disabled' })
  await weekly.getByRole('button', { name: 'Publish alias and totals' }).click()
  await expect(weekly.getByText('Copper Trail')).toBeVisible()
  await weekly.getByRole('link', { name: 'View rankings' }).click()
  await expect(page).toHaveURL(/\/party-rankings$/)
  const visitor = await context.newPage()
  await mockRankings(visitor, true)
  await visitor.goto('/party-rankings')
  const table = visitor.getByRole('table', { name: 'Confirmed maps and sessions by party' })
  await expect(table.getByRole('row', { name: '2 Copper Trail 24 3' })).toBeVisible()
  await expect(table).not.toContainText(groupId)
  await visitor.getByRole('main').screenshot({ path: testInfo.outputPath('weekly-party-rankings.png'), animations: 'disabled' })
  const audit = await new AxeBuilder({ page: visitor }).include('main').analyze()
  expect(audit.violations.filter(issue => issue.impact === 'serious' || issue.impact === 'critical')).toEqual([])
  expect(await visitor.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(visitor.viewportSize()!.width)

  await page.goto('/dashboard/runs')
  await weekly.getByRole('button', { name: 'Withdraw public totals' }).click()
  await expect(weekly.getByRole('button', { name: 'Publish weekly totals' })).toBeVisible()
  await visitor.reload()
  await expect(table.getByText('Moss and Flint')).toBeVisible()
  await expect(table.getByText('Copper Trail')).toHaveCount(0)

  await weekly.getByRole('combobox', { name: 'Week', exact: true }).selectOption(closedWeek)
  await expect(weekly.getByText('Flint Veterans')).toBeVisible()
  await expect(weekly.getByRole('button', { name: 'Edit public alias' })).toHaveCount(0)
  await weekly.getByRole('button', { name: 'Withdraw public totals' }).click()
  await expect(weekly.getByText('Flint Veterans')).toHaveCount(0)
  expect(aliases.has(closedWeek)).toBe(false)
})

test('a party links a published setup version and visitors see aggregate setup usage', async ({ page, context }, testInfo) => {
  const runId = '30000000-0000-0000-0000-000000000076'
  const version = {
    id: '30000000-0000-0000-0000-000000000077', name: strategyName, version: 1,
    published_at: '2026-12-10T18:00:00Z',
  }
  const startedAt = '2026-12-11T19:00:00Z'
  const finishedAt = '2026-12-11T19:30:00Z'
  let published = false
  let assigned = false
  await mockApp(page, 'poe1', [], { workspaces: [covensWorkspace] })
  await page.route('**/rest/v1/rpc/list_party_strategy_setup_versions', route => {
    expect(route.request().postDataJSON()).toEqual({ p_strategy_id: strategyId })
    return route.fulfill({ json: published ? [version] : [] })
  })
  await page.route('**/rest/v1/rpc/publish_party_strategy_setup_version', route => {
    expect(route.request().postDataJSON()).toEqual({ p_strategy_id: strategyId })
    published = true
    return route.fulfill({ json: version.id })
  })
  await page.route('**/rest/v1/rpc/list_party_run_sessions', route => route.fulfill({ json: [{
    id: runId, group_id: groupId, recorder_id: userId, participant_ids: [userId], game: 'poe1', league: 'Covens',
    started_at: startedAt, finished_at: finishedAt, status: 'completed', strategy_context: null,
    review_summary: {
      version: 1, source: 'client_log',
      maps: [{ area: 'MapWorldsStrand', area_level: 83, visits: [{ started_at: startedAt, ended_at: finishedAt }] }],
    },
  }] }))
  await page.route('**/rest/v1/rpc/get_party_run_shared_setup', route => {
    expect(route.request().postDataJSON()).toEqual({ p_session_id: runId })
    return route.fulfill({ json: {
      can_attach: true, can_detach: assigned, assigned, setup: assigned ? version : null,
    } })
  })
  await page.route('**/rest/v1/rpc/get_party_run_valuation', route => route.fulfill({ json: null }))
  await page.route('**/rest/v1/rpc/list_party_run_setup_versions', route => {
    expect(route.request().postDataJSON()).toEqual({ p_session_id: runId, p_search: '' })
    return route.fulfill({ json: published ? [version] : [] })
  })
  await page.route('**/rest/v1/rpc/set_party_run_shared_setup', route => {
    expect(route.request().postDataJSON()).toEqual({ p_session_id: runId, p_version_id: assigned ? null : version.id })
    assigned = !assigned
    return route.fulfill({ json: null })
  })

  await page.goto(`/dashboard/strategies/${strategyId}`)
  const owner = page.getByRole('region', { name: 'Shared setup versions' })
  await owner.getByRole('button', { name: 'Publish setup version' }).click()
  await expect(owner.getByRole('listitem')).toContainText('Version 1')
  await owner.screenshot({ path: testInfo.outputPath('publish-setup-version.png'), animations: 'disabled' })

  await page.goto(`/dashboard/runs?run=${runId}`)
  const sharedSetup = page.getByRole('region', { name: 'Shared setup', exact: true })
  await sharedSetup.getByRole('button', { name: 'Link setup version' }).click()
  await sharedSetup.getByRole('combobox', { name: 'Setup version' }).selectOption(version.id)
  await sharedSetup.screenshot({ path: testInfo.outputPath('link-setup-version.png'), animations: 'disabled' })
  await sharedSetup.getByRole('button', { name: 'Share setup use' }).click()
  await expect(sharedSetup.getByText('Setup version linked.')).toBeVisible()

  const visitor = await context.newPage()
  await mockApp(visitor, 'guest', [])
  await visitor.route('**/rest/v1/rpc/list_public_party_strategy_setup_versions', route => {
    expect(route.request().postDataJSON()).toEqual({ p_strategy_id: strategyId })
    return route.fulfill({ json: published ? [version] : [] })
  })
  await visitor.route('**/rest/v1/rpc/get_public_party_strategy_setup_version', route => {
    expect(route.request().postDataJSON()).toEqual({ p_version_id: version.id })
    return route.fulfill({ json: {
      description: 'Run Strand for Essences with a fixed 12c map budget.',
      atlas_tree_url: null, scarabs: [], threads: [], map_trade_link: null, map_requirements: {},
      map_cost: 12, difficulty: 'normal',
    } })
  })
  await visitor.route('**/rest/v1/rpc/get_party_strategy_popularity', route => {
    expect(route.request().headers().authorization ?? '').not.toContain('fixture-access')
    expect(route.request().postDataJSON()).toEqual({ p_strategy_id: strategyId })
    return route.fulfill({ json: assigned ? [{ version: 1, published_at: version.published_at, parties: 3, runs: 5 }] : [] })
  })
  await visitor.goto(`/preview/strategies/${strategyId}`)
  const publishedSetups = visitor.getByRole('region', { name: 'Published setup versions' })
  await publishedSetups.getByRole('combobox', { name: 'View a setup version' }).selectOption(version.id)
  await expect(publishedSetups.getByText('Run Strand for Essences with a fixed 12c map budget.')).toBeVisible()
  await publishedSetups.screenshot({ path: testInfo.outputPath('inspect-published-setup.png'), animations: 'disabled' })
  const popularity = visitor.getByRole('region', { name: 'Shared setup usage' })
  await expect(popularity).toContainText('3 parties · 5 runs')
  await expect(popularity).not.toContainText(groupId)
  await popularity.screenshot({ path: testInfo.outputPath('public-setup-usage.png'), animations: 'disabled' })
  const audit = await new AxeBuilder({ page: visitor }).include('main').analyze()
  expect(audit.violations.filter(issue => issue.impact === 'serious' || issue.impact === 'critical')).toEqual([])
  expect(await visitor.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(visitor.viewportSize()!.width)

  await sharedSetup.getByRole('button', { name: 'Withdraw setup use' }).click()
  await expect(sharedSetup.getByText('Setup use withdrawn.')).toBeVisible()
  await visitor.reload()
  await expect(visitor.getByRole('heading', { name: strategyName })).toBeVisible()
  await expect(popularity).toHaveCount(0)
})

test('an organizer reviews and explicitly sends a public recruiting post', async ({ page }, testInfo) => {
  await mockApp(page, 'poe1', [covensWorkspace])
  const listing = {
    id: listingId, title: 'Weekend Essence duo', league: 'Covens', expires_at: '2026-12-13T21:00:00Z',
    is_private: false, details: null, roles: 'Carry', language: 'English',
  }
  await page.route('**/rest/v1/rpc/my_party_finder_groups', route => route.fulfill({ json: [{
    id: groupId, name: 'Copper Trail', league: 'Covens', is_private: false,
    listing, listing_id: listingId, listing_open: true,
  }] }))
  let posts = 0
  await page.route('**/functions/v1/poe-party-finder-discord', route => {
    const body = route.request().postDataJSON()
    expect(body).toEqual({ action: expect.stringMatching(/^(status|post)$/), listing_id: listingId })
    if (body.action === 'post') posts++
    return route.fulfill({ json: { status: posts ? 'posted' : 'ready' } })
  })

  await page.goto('/party-finder?view=recruitment')
  const organizer = page.getByRole('article', { name: 'Recruitment for Copper Trail' })
  await organizer.getByRole('button', { name: 'Post to Discord', exact: true }).click()
  await organizer.getByRole('button', { name: 'Cancel', exact: true }).click()
  expect(posts).toBe(0)
  await organizer.getByRole('button', { name: 'Post to Discord', exact: true }).click()
  await expect(organizer.getByRole('button', { name: 'Confirm Discord post' })).toBeVisible()
  expect(posts).toBe(0)
  await organizer.screenshot({ path: testInfo.outputPath('review-discord-post.png'), animations: 'disabled' })
  await organizer.getByRole('button', { name: 'Confirm Discord post' }).click()
  await expect(organizer.getByText('Posted to Discord.')).toBeVisible()
  await organizer.screenshot({ path: testInfo.outputPath('discord-posted.png'), animations: 'disabled' })
  expect(posts).toBe(1)
  await page.reload()
  await expect(organizer.getByText('Posted to Discord.')).toBeVisible()
  expect(posts).toBe(1)
})
