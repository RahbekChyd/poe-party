import type { Page } from '@playwright/test'
import { expect, groupId, test, userId } from './fixture'
import { covensWorkspace, mockApp } from './ui-data'
import type { PartyRunContribution, PartyRunSession } from '../../src/components/party-runs/usePartyRuns'
import type { PartyRunLogReview } from '../../src/lib/party-run-log'

const teammateId = '10000000-0000-0000-0000-000000000022'
const timestamp = (clock: string) => `2026-11-28T${clock}.000Z`
const runStart = timestamp('19:00:00')
const runFinish = timestamp('19:10:00')
const timedRun = 'Record a timed run or enter a manual recap'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

function clientLog(...messages: [clock: string, message: string, level?: string][]) {
  return {
    name: 'Client.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(messages.map(([clock, message, level = 'INFO'], index) =>
      `2026/11/28 ${clock} ${100 + index} 0000000a [${level} Client 72] ${message}`,
    ).join('\n')),
  }
}

async function mockRoster(page: Page, recorderId = userId) {
  await page.route('**/rest/v1/group_members?*', (route) => {
    if (new URL(route.request().url()).searchParams.get('select')?.includes('group:groups')) {
      return route.fallback()
    }
    return route.fulfill({ json: [
      { role: 'admin', gameplay_role: 'Carry', user: { id: recorderId, display_name: 'Recorder' } },
      {
        role: recorderId === userId ? 'editor' : 'viewer',
        gameplay_role: 'Aurabot',
        user: { id: recorderId === userId ? teammateId : userId, display_name: 'Teammate' },
      },
    ] })
  })
}

const importedStart = timestamp('19:00:03')
const importedFinish = timestamp('19:05:03')
const importedSummary: PartyRunLogReview = {
  version: 1,
  source: 'client_log',
  maps: [
    { area: 'MapWorldsStrand', visits: [{ started_at: importedStart, ended_at: timestamp('19:01:03') }] },
    { area: 'MapWorldsDunes', visits: [{ started_at: timestamp('19:04:03'), ended_at: importedFinish }] },
  ],
}

test('an organizer imports their latest mapping block before choosing any party members', async ({ page }) => {
  await mockApp(page, 'poe1')
  await mockRoster(page)
  let run: PartyRunSession | undefined
  const runWrites: string[] = []
  page.on('request', request => {
    if (/\/rpc\/(start_party_run_session|import_party_run_session|save_party_run_review)$/.test(request.url())) {
      runWrites.push(request.url().split('/').pop() ?? '')
    }
  })
  await page.route('**/rest/v1/rpc/list_party_run_sessions', route => route.fulfill({ json: run ? [run] : [] }))
  await page.route('**/rest/v1/rpc/import_party_run_session', route => {
    const body = route.request().postDataJSON()
    expect(body).toEqual({
      p_group_id: groupId,
      p_session_id: expect.any(String),
      p_started_at: importedStart,
      p_finished_at: importedFinish,
      p_summary: importedSummary,
    })
    run = {
      id: body.p_session_id, group_id: groupId, recorder_id: userId, participant_ids: [userId],
      strategy_context: null, started_at: importedStart, finished_at: importedFinish,
      status: 'completed', review_summary: body.p_summary,
    }
    return route.fulfill({ json: run })
  })
  await page.route('**/rest/v1/rpc/list_party_run_contributions', (route) => {
    expect(route.request().postDataJSON()).toEqual({ p_session_id: run?.id })
    return route.fulfill({ json: [] })
  })

  await page.goto('/dashboard/runs')
  const importer = page.getByRole('region', { name: 'Record your first run' })
  const input = importer.getByLabel('Select Client.txt')
  await expect(importer.getByRole('checkbox')).toHaveCount(0)
  await input.setInputFiles(clientLog(['19:00:00', '@From FixturePrivateCharacter: discarded chat']))
  await expect(importer.getByRole('alert')).toContainText('No supported area events were found')
  await expect(importer.getByRole('button', { name: 'Save run recap' })).toHaveCount(0)

  await input.setInputFiles(clientLog(
    ['17:01:02', 'Generating level 83 area "MapWorldsBeach" with seed 987654321', 'DEBUG'],
    ['17:01:03', ': You have entered Beach.'],
    ['17:02:03', ': You have entered Hideout.'],
    ['19:00:02', 'Generating level 83 area "MapWorldsStrand" with seed 123456789', 'DEBUG'],
    ['19:00:03', ': You have entered Strand.'],
    ['19:00:04', '@From FixturePrivateCharacter: discarded chat'],
    ['19:01:03', ': You have entered Hideout.'],
    ['19:04:02', 'Generating level 83 area "MapWorldsDunes" with seed 234567891', 'DEBUG'],
    ['19:04:03', ': You have entered Dunes.'],
    ['19:05:03', ': You have entered Hideout.'],
  ))
  const detectedTimes = importer.getByRole('group', { name: 'Detected run window' }).locator('time')
  await expect(detectedTimes.first()).toHaveAttribute('datetime', importedStart)
  await expect(detectedTimes.last()).toHaveAttribute('datetime', importedFinish)
  await expect(importer.getByText('2 maps · 2 min in maps')).toBeVisible()
  expect(runWrites).toEqual([])
  await importer.getByRole('button', { name: 'Save run recap' }).click()

  const history = page.getByRole('region', { name: 'Run history' })
  await expect(history.getByText('2 maps · 2 min in maps')).toBeVisible()
  expect(runWrites).toEqual(['import_party_run_session'])
  await history.getByRole('button', { name: 'Compare teammate logs' }).click()
  await expect(history.getByRole('list', { name: 'Member log comparison' })).toContainText('Recorder')
  await expect(history.getByRole('button', { name: 'Add my log' })).toHaveCount(0)
})

test('a teammate compares their own overlapping map visits without sending the log file', async ({ page }) => {
  await mockApp(page, 'poe1', [], { membershipRole: 'viewer' })
  await mockRoster(page, teammateId)
  let run: PartyRunSession = {
    id: '30000000-0000-0000-0000-000000000001', group_id: groupId, recorder_id: teammateId,
    participant_ids: [teammateId], strategy_context: null, started_at: importedStart, finished_at: importedFinish,
    status: 'completed', review_summary: importedSummary,
  }
  const contributions: PartyRunContribution[] = []
  await page.route('**/rest/v1/rpc/list_party_run_sessions', route => route.fulfill({ json: [run] }))
  await page.route('**/rest/v1/rpc/list_party_run_contributions', (route) => {
    expect(route.request().postDataJSON()).toEqual({ p_session_id: run.id })
    return route.fulfill({ json: contributions })
  })
  await page.route('**/rest/v1/rpc/save_party_run_contribution', (route) => {
    const body = route.request().postDataJSON()
    expect(body).toEqual({
      p_session_id: run.id,
      p_summary: {
        version: 1,
        source: 'client_log',
        maps: [
          { area: 'MapWorldsStrand', visits: [{ started_at: importedStart, ended_at: timestamp('19:00:33') }] },
          { area: 'MapWorldsBeach', visits: [{ started_at: timestamp('19:04:15'), ended_at: timestamp('19:04:45') }] },
        ],
      },
    })
    contributions.push({ user_id: userId, summary: body.p_summary })
    run = { ...run, participant_ids: [teammateId, userId] }
    return route.fulfill({ json: null })
  })

  await page.goto('/dashboard/runs')
  await expect(page.getByRole('button', { name: 'Start run', exact: true })).toHaveCount(0)
  const history = page.getByRole('region', { name: 'Run history' })
  await history.getByRole('button', { name: 'Compare teammate logs' }).click()
  const memberLogs = history.getByRole('list', { name: 'Member log comparison' })
  await expect(memberLogs.getByRole('listitem')).toHaveCount(1)
  await history.getByRole('button', { name: 'Add my log' }).click()
  await history.getByLabel('Select Client.txt').setInputFiles(clientLog(
    ['18:59:54', 'Generating level 83 area "MapWorldsStrand" with seed 345678912', 'DEBUG'],
    ['18:59:55', ': You have entered Strand.'],
    ['19:00:14', '@From FixturePrivateCharacter: discarded chat'],
    ['19:00:33', ': You have entered Hideout.'],
    ['19:04:14', 'Generating level 83 area "MapWorldsBeach" with seed 456789123', 'DEBUG'],
    ['19:04:15', ': You have entered Beach.'],
    ['19:04:45', ': You have entered Hideout.'],
  ))
  await expect(history.getByText('2 maps · 1 min in maps')).toBeVisible()
  expect(contributions).toEqual([])
  await history.getByRole('button', { name: 'Add log to recap' }).click()
  await expect(memberLogs.getByRole('listitem')).toHaveCount(2)
  await expect(memberLogs.getByRole('listitem').filter({ hasText: 'Teammate' })).toContainText(/1 maps? · 0\.5 min/)
  await expect(history.getByText('1 of 2', { exact: true })).toBeVisible()
  await expect(history.getByRole('button', { name: 'Replace my log' })).toBeVisible()
})

test('a party records and reviews a run without sending the client log', async ({ page }) => {
  await mockApp(page, 'poe1')
  let run: PartyRunSession | undefined
  await mockRoster(page)
  await page.route('**/rest/v1/rpc/list_party_run_sessions', (route) => route.fulfill({ json: run ? [run] : [] }))
  await page.route('**/rest/v1/rpc/start_party_run_session', (route) => {
    const body = route.request().postDataJSON()
    expect(body.p_participant_ids).toEqual([userId, teammateId])
    expect(body.p_group_id).toBe(groupId)
    run = {
      id: body.p_session_id, group_id: groupId, recorder_id: userId,
      participant_ids: body.p_participant_ids, strategy_context: null,
      started_at: runStart, finished_at: null, status: 'active', review_summary: null,
    }
    return route.fulfill({ json: run })
  })
  await page.route('**/rest/v1/rpc/finish_party_run_session', (route) => {
    if (!run) throw new Error('Expected an active run')
    run = { ...run, status: 'review', finished_at: runFinish }
    return route.fulfill({ json: run })
  })
  await page.route('**/rest/v1/rpc/save_party_run_review', (route) => {
    if (!run) throw new Error('Expected a reviewed run')
    const body = route.request().postDataJSON()
    expect(body).toEqual({
      p_session_id: run.id,
      p_summary: {
        version: 1,
        source: 'client_log',
        maps: [{
          area: 'MapWorldsStrand',
          visits: [{
            started_at: timestamp('19:00:03'),
            ended_at: timestamp('19:01:03'),
          }],
        }],
      },
    })
    run = { ...run, status: 'completed', review_summary: body.p_summary }
    return route.fulfill({ json: run })
  })

  await page.goto('/dashboard/runs')
  await expect(page.getByRole('heading', { name: 'Record your first run' })).toBeVisible()
  await page.getByText(timedRun, { exact: true }).click()
  await expect(page.getByRole('checkbox', { name: /Recorder/ })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: /Teammate/ })).not.toBeChecked()
  await page.getByRole('checkbox', { name: /Teammate/ }).check()
  await page.getByRole('button', { name: 'Start run', exact: true }).click()
  await page.getByRole('button', { name: 'Finish run' }).click()
  await page.getByLabel('Select Client.txt').setInputFiles({
    name: 'Client.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from([
      '2026/11/28 19:00:02 123 0000000a [DEBUG Client 72] Generating level 83 area "MapWorldsStrand" with seed 111',
      '2026/11/28 19:00:03 124 0000000b [INFO Client 72] : You have entered Strand.',
      '2026/11/28 19:00:04 125 0000000b [INFO Client 72] @From Sender: private text',
      '2026/11/28 19:01:03 126 0000000b [INFO Client 72] : You have entered Hideout.',
    ].join('\n')),
  })
  await expect(page.getByText('1 map · 1 min in maps')).toBeVisible()
  await page.getByRole('button', { name: 'Save run recap' }).click()
  await expect(page.getByRole('region', { name: 'Run history' }).getByText('1 map · 1 min in maps')).toBeVisible()
})

test('a one-member legacy workspace can start and save a manual recap', async ({ page }) => {
  await mockApp(page, 'poe1', [], { workspaces: [{ ...covensWorkspace, is_solo: true }] })
  let run: PartyRunSession | undefined
  const deprecatedRequests: string[] = []
  page.on('request', request => {
    if (request.url().endsWith('/party_run_pilot_enabled')) deprecatedRequests.push(request.url())
  })
  await page.route('**/rest/v1/rpc/list_party_run_sessions', route => route.fulfill({ json: run ? [run] : [] }))
  await page.route('**/rest/v1/rpc/start_party_run_session', route => {
    const body = route.request().postDataJSON()
    expect(body.p_participant_ids).toEqual([userId])
    expect(body.p_recorder_id).toBe(userId)
    expect(body.p_group_id).toBe(groupId)
    run = {
      id: body.p_session_id, group_id: groupId, recorder_id: userId,
      participant_ids: [userId], strategy_context: null,
      started_at: runStart, finished_at: null, status: 'active', review_summary: null,
    }
    return route.fulfill({ json: run })
  })
  await page.route('**/rest/v1/rpc/finish_party_run_session', route => {
    if (!run) throw new Error('Expected an active run')
    run = { ...run, status: 'review', finished_at: runFinish }
    return route.fulfill({ json: run })
  })
  await page.route('**/rest/v1/rpc/save_party_run_review', route => {
    if (!run) throw new Error('Expected a reviewed run')
    const body = route.request().postDataJSON()
    expect(body.p_summary).toEqual({ version: 1, source: 'manual', reported_map_count: 2, reported_minutes: 8 })
    run = { ...run, status: 'completed', review_summary: body.p_summary }
    return route.fulfill({ json: run })
  })

  await page.goto('/dashboard/runs')
  await expect(page.getByRole('heading', { name: 'Record your first run' })).toBeVisible()
  await expect(page.getByLabel('Select Client.txt')).toBeAttached()
  await page.getByText(timedRun, { exact: true }).click()
  await expect(page.getByRole('checkbox', { name: 'Fixture Player' })).toBeChecked()
  await page.getByRole('button', { name: 'Start run', exact: true }).click()
  await page.getByRole('button', { name: 'Finish run' }).click()
  await page.getByRole('button', { name: 'Enter a manual recap' }).click()
  await page.getByLabel('Maps played').fill('2')
  await page.getByLabel('Minutes in maps').fill('8')
  await page.getByRole('button', { name: 'Save manual recap' }).click()
  await expect(page.getByRole('region', { name: 'Run history' }).getByText('2 maps · 8 minutes in maps · Manual recap')).toBeVisible()
  expect(deprecatedRequests).toEqual([])
})

test('viewers see where run recaps appear and who can record', async ({ page }) => {
  await mockApp(page, 'poe1', [], { membershipRole: 'viewer' })
  await page.goto('/dashboard/runs')
  await expect(page.getByText(/admin or editor can .*run/i)).toBeVisible()
  await expect(page.getByRole('region', { name: 'Run history' }).getByText(/saved recaps will appear/i)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start run', exact: true })).toHaveCount(0)
})
