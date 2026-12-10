import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page, TestInfo } from '@playwright/test'
import type { PartyRunLogReview } from '../../src/lib/party-run-log'
import { expect, groupId, test, userId } from './fixture'
import { covensWorkspace, mockApp } from './ui-data'

const teammateId = '10000000-0000-0000-0000-000000000022'
const selectedRunId = '30000000-0000-0000-0000-000000000061'
const priorRunId = '30000000-0000-0000-0000-000000000062'
const otherTierRunId = '30000000-0000-0000-0000-000000000063'
const otherLeagueRunId = '30000000-0000-0000-0000-000000000064'
const beforeId = '40000000-0000-0000-0000-000000000061'
const afterId = '40000000-0000-0000-0000-000000000062'
const incompatibleCaptureId = '40000000-0000-0000-0000-000000000063'
const weekStart = '2026-12-07'
const lootTabId = 'a0b1c2d3e4'
const activity = 'Essence farming'
const areas = [
  'MapWorldsStrand', 'MapWorldsDunes', 'MapWorldsBeach', 'MapWorldsCemetery',
  'MapWorldsStrand', 'MapWorldsDunes', 'MapWorldsBeach', 'MapWorldsStrand',
]

test.use({ timezoneId: 'UTC', locale: 'en-US' })

function runFixture(id: string, day: string, title: string, recorderId: string, minutesPerMap: number, windowMinutes: number, areaLevel = 83) {
  const started = Date.parse(`${day}T19:00:00Z`)
  const at = (minutes: number) => new Date(started + minutes * 60_000).toISOString()
  const review: PartyRunLogReview = {
    version: 1,
    source: 'client_log',
    maps: areas.map((area, index) => ({
      area,
      area_level: areaLevel,
      visits: [{ started_at: at(index * 5), ended_at: at(index * 5 + minutesPerMap) }],
    })),
  }
  return {
    id,
    group_id: groupId,
    game: 'poe1',
    league: covensWorkspace.league,
    recorder_id: recorderId,
    participant_ids: [recorderId, recorderId === userId ? teammateId : userId],
    strategy_context: { id, name: title, atlas_tree_url: null, setup_cutoff_at: at(0) },
    started_at: at(0),
    finished_at: at(windowMinutes),
    status: 'completed',
    review_summary: review,
  }
}

async function mockPilot(page: Page, role: 'admin' | 'viewer') {
  const recorderId = role === 'admin' ? userId : teammateId
  const selected = runFixture(selectedRunId, role === 'viewer' ? '2026-12-07' : '2026-12-10', 'Essences at league start', recorderId, 4, 42)
  const prior = runFixture(priorRunId, '2026-12-08', 'Essences with a faster carry', recorderId, 3, 39)
  const otherTier = runFixture(otherTierRunId, '2026-12-07', 'Lower-tier essence pass', recorderId, 3, 40, 80)
  const otherLeague = { ...runFixture(otherLeagueRunId, '2026-12-04', 'Previous league essences', recorderId, 4, 42), league: 'Standard' }
  const runs = [selected, prior, otherTier, otherLeague]
  const pricing = { pricing_source: 'poe.ninja', pricing_market: covensWorkspace.league, pricing_version: '1' }
  let optedIn = role === 'viewer'
  let submitted = role === 'viewer'
  let confirmed = false
  let reviewRevision = 'reviewed-evidence'
  let valuation: unknown = null

  await page.clock.setFixedTime(new Date('2026-12-10T21:00:00Z'))
  await mockApp(page, 'poe1', [], { membershipRole: role })
  await page.route('**/rest/v1/group_members?*', (route) => {
    const select = new URL(route.request().url()).searchParams.get('select')
    if (select?.includes('group:groups')) return route.fallback()
    return route.fulfill({ json: [
      { role: 'admin', gameplay_role: 'Carry', user: { id: recorderId, display_name: 'Ash Ranger' } },
      { role: 'viewer', gameplay_role: 'Aurabot', user: { id: recorderId === userId ? teammateId : userId, display_name: 'Moss Guardian' } },
    ] })
  })
  await page.route('**/rest/v1/rpc/*', (route) => {
    const rpc = new URL(route.request().url()).pathname.split('/').at(-1)
    const body = route.request().postDataJSON()
    switch (rpc) {
      case 'list_party_run_sessions':
        return route.fulfill({ json: role === 'viewer' ? runs.slice(1) : runs })
      case 'get_party_run_session':
        expect(body).toEqual({ p_session_id: selectedRunId })
        return route.fulfill({ json: selected })
      case 'list_party_run_contributions':
        return route.fulfill({ json: [{ user_id: role === 'viewer' ? userId : teammateId, summary: selected.review_summary }] })
      case 'list_party_run_classifications':
        return route.fulfill({ json: runs.map(({ id }) => ({
          session_id: id, map_tier: id === otherTierRunId ? 13 : 16, activity, party_size: 2,
        })) })
      case 'get_party_run_weekly':
        expect(body).toMatchObject({ p_group_id: groupId })
        return route.fulfill({ json: {
          opted_in: optedIn, week_start: weekStart, maps: confirmed ? 16 : optedIn ? 8 : 0,
          sessions: confirmed ? 2 : optedIn ? 1 : 0,
          pending_session_ids: optedIn && submitted && !confirmed ? [selectedRunId] : [],
          shared_this_week: true, shared_previous_week: true,
        } })
      case 'set_party_run_weekly_opt_in':
        expect(body).toMatchObject({ p_group_id: groupId, p_enabled: expect.any(Boolean) })
        optedIn = body.p_enabled
        return route.fulfill({ json: null })
      case 'get_party_run_pilot':
        return route.fulfill({ json: {
          map_tier: 16, activity, party_size: 2,
          opted_in: optedIn, score_status: confirmed ? 'confirmed' : submitted ? 'pending' : 'none', map_count: submitted ? 8 : null,
          candidate_maps: 8, confirmed_by: confirmed ? userId : null,
          revision: reviewRevision, can_classify: role === 'admin', can_submit: role === 'admin' && optedIn,
          can_confirm: role === 'viewer' && !confirmed, can_withdraw: role === 'admin',
        } })
      case 'submit_party_run_score':
        expect(body).toEqual({ p_session_id: selectedRunId, p_map_count: 8 })
        submitted = true
        return route.fulfill({ json: null })
      case 'confirm_party_run_score':
        expect(body).toEqual({ p_session_id: selectedRunId, p_map_count: 8, p_revision: reviewRevision })
        if (reviewRevision === 'reviewed-evidence') {
          reviewRevision = 'updated-evidence'
          return route.fulfill({ status: 409, json: { message: 'A teammate updated the run. Review the current evidence and try again.' } })
        }
        confirmed = true
        return route.fulfill({ json: null })
      case 'get_party_run_valuation':
        return route.fulfill({ json: body.p_session_id === selectedRunId ? valuation : null })
      case 'list_party_run_loot_captures':
        expect(body).toEqual({ p_session_id: selectedRunId })
        return route.fulfill({ json: {
          before: [{ id: beforeId, started_at: '2026-12-10T18:52:00Z', completed_at: '2026-12-10T18:54:00Z', ...pricing, tabs: [{ id: lootTabId, name: 'Loot baseline' }] }],
          after: [
            { id: afterId, started_at: '2026-12-10T19:43:00Z', completed_at: '2026-12-10T19:45:00Z', ...pricing, tabs: [
              { id: lootTabId, name: 'Party loot' }, { id: 'a0b1c2d3f0', name: 'Trade tab' },
            ] },
            { id: incompatibleCaptureId, started_at: '2026-12-10T19:49:00Z', completed_at: '2026-12-10T19:51:00Z', ...pricing,
              pricing_market: 'Standard', tabs: [{ id: lootTabId, name: 'Party loot' }] },
          ],
        } })
      case 'save_party_run_valuation':
        expect(body).toEqual({ p_session_id: selectedRunId, p_before_id: beforeId, p_after_id: afterId, p_tab_ids: [lootTabId], p_costs_chaos: 48 })
        valuation = {
          owner_id: userId, before_id: beforeId, after_id: afterId, tab_ids: [lootTabId], ...pricing,
          before_chaos: 0, after_chaos: 468, costs_chaos: 48, net_chaos: 420,
          chaos_per_map: 52.5, chaos_per_hour: 600,
        }
        return route.fulfill({ json: valuation })
      default:
        return route.fallback()
    }
  })
}

async function preview(page: Page, region: Locator, testInfo: TestInfo, filename: string) {
  await expect(region).toBeVisible()
  const viewport = page.viewportSize()
  if (viewport) {
    const bounds = await region.boundingBox()
    expect(bounds?.width).toBeLessThanOrEqual(viewport.width)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width)
  }
  await region.screenshot({ path: testInfo.outputPath(filename), animations: 'disabled' })
}

async function checkAccessibility(page: Page, region: Locator) {
  const heading = await region.getAttribute('aria-labelledby')
  const { violations } = await new AxeBuilder({ page })
    .include(`section[aria-labelledby="${heading}"]`)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(violations.filter(item => item.impact === 'serious' || item.impact === 'critical')).toEqual([])
}

test('a teammate confirms matching maps and the workspace weekly total refreshes', async ({ page }, testInfo) => {
  await mockPilot(page, 'viewer')
  await page.goto('/dashboard/runs')
  const weekly = page.getByRole('region', { name: 'Weekly maps' })
  await expect(weekly).toContainText('Maps confirmed')
  await expect(weekly.getByRole('button', { name: 'Leave weekly pilot' })).toHaveCount(0)
  await expect(page.getByRole('list', { name: 'Saved runs' })).not.toContainText('Essences at league start')
  await preview(page, weekly, testInfo, 'weekly-pending.png')
  const olderRunRequest = page.waitForRequest('**/rest/v1/rpc/get_party_run_session')
  await weekly.getByRole('link', { name: 'Review shared maps' }).click()
  await olderRunRequest

  const shared = page.getByRole('region', { name: 'Shared maps' })
  await shared.getByLabel('Shared maps tally').fill('8')
  await preview(page, shared, testInfo, 'weekly-confirmation.png')
  await checkAccessibility(page, shared)
  await shared.getByRole('button', { name: 'Confirm shared maps' }).click()
  await expect(shared.getByRole('alert')).toContainText('A teammate updated the run')
  await expect(shared.getByLabel('Shared maps tally')).toHaveValue('')
  await shared.getByLabel('Shared maps tally').fill('8')
  await shared.getByRole('button', { name: 'Confirm shared maps' }).click()
  await expect(shared).toContainText(/confirmed/i)

  await page.goBack()
  await expect(weekly).toContainText('16')
  await expect(weekly.getByRole('link', { name: 'Review shared maps' })).toHaveCount(0)
  await preview(page, weekly, testInfo, 'weekly-confirmed.png')
})

test('an organizer joins the weekly pilot and compares two runs only when their classifications agree', async ({ page }, testInfo) => {
  await mockPilot(page, 'admin')
  await page.goto('/dashboard/runs')
  const weekly = page.getByRole('region', { name: 'Weekly maps' })
  await weekly.getByRole('button', { name: 'Join weekly pilot' }).click()
  await expect(weekly).toContainText('Maps confirmed')
  await page.getByRole('link', { name: /Essences at league start/ }).click()
  await page.getByRole('link', { name: 'Compare teammate logs' }).click()
  const shared = page.getByRole('region', { name: 'Shared maps' })
  await shared.getByLabel('Shared maps tally').fill('0')
  await expect(shared.getByRole('button', { name: 'Submit shared maps' })).toBeDisabled()
  await shared.getByLabel('Shared maps tally').fill('8')
  await shared.getByRole('button', { name: 'Submit shared maps' }).click()
  await expect(shared).toContainText('Waiting for a teammate to confirm.')
  await page.getByRole('link', { name: 'Compare runs', exact: true }).click()
  const comparison = page.getByRole('region', { name: 'Compare runs' })
  const against = comparison.getByLabel('Choose a comparable run')
  await expect(against.getByRole('option', { name: /Lower-tier essence pass/ })).toHaveCount(0)
  await expect(against.getByRole('option', { name: /Previous league essences/ })).toHaveCount(0)
  await against.selectOption(priorRunId)
  await expect(comparison).toContainText('Median time per map')
  await expect(comparison).toContainText('Maps per hour')
  await expect(comparison.getByRole('region', { name: 'Selected run' })).toContainText('11.4')
  await expect(comparison.getByRole('region', { name: 'Comparison run' })).toContainText('12.3')
  await preview(page, comparison, testInfo, 'comparable-runs.png')
  await checkAccessibility(page, comparison)
  await page.reload()
  await expect(against).toHaveValue(priorRunId)

  await page.goto('/dashboard/runs')
  await weekly.getByRole('button', { name: 'Leave weekly pilot' }).click()
  await weekly.getByRole('button', { name: 'Confirm leaving' }).click()
  await expect(weekly.getByRole('button', { name: 'Join weekly pilot' })).toBeVisible()
  await expect(weekly).not.toContainText('Maps confirmed')
})

test('an organizer links the same loot tab across snapshots and sees the saved estimate', async ({ page }, testInfo) => {
  await mockPilot(page, 'admin')
  await page.goto(`/dashboard/runs?run=${selectedRunId}`)
  const currency = page.getByRole('region', { name: 'Estimated currency' })
  await currency.getByRole('button', { name: 'Link loot snapshots' }).click()
  await currency.getByLabel('Before the run').selectOption(beforeId)
  const after = currency.getByLabel('After the run')
  await expect(after.locator(`option[value="${incompatibleCaptureId}"]`)).toHaveCount(0)
  await after.selectOption(afterId)
  await expect(currency.getByRole('checkbox', { name: 'Trade tab' })).toHaveCount(0)
  await currency.getByRole('checkbox', { name: /loot/i }).check()
  await expect(currency.getByRole('button', { name: 'Save estimate' })).toBeDisabled()
  await currency.getByLabel('Costs (chaos)').fill('48')
  await preview(page, currency, testInfo, 'link-loot-snapshots.png')
  await checkAccessibility(page, currency)
  await currency.getByRole('button', { name: 'Save estimate' }).click()

  await expect(currency).toContainText('Estimated net currency')
  await expect(currency).toContainText('420')
  await expect(currency).toContainText('52.5')
  await expect(currency).toContainText('600')
  await preview(page, currency, testInfo, 'saved-currency-estimate.png')
})
