import type { Page } from '@playwright/test'
import { expect, groupId, test, userId } from './fixture'
import { covensWorkspace, mockApp as mockWorkspaceApp, poe2GroupId } from './ui-data'
import type { PartyRunContribution, PartyRunSession } from '../../src/components/party-runs/usePartyRuns'
import type { PartyRunLogReview } from '../../src/lib/party-run-log'

const teammateId = '10000000-0000-0000-0000-000000000022'
const runWorkspace = { group_id: groupId, game: 'poe1', league: covensWorkspace.league } as const
const timestamp = (clock: string) => `2026-11-28T${clock}.000Z`
const runStart = timestamp('19:00:00')
const runFinish = timestamp('19:10:00')
const timedRun = 'Start timed run'

test.use({ timezoneId: 'UTC', locale: 'en-US' })

async function mockApp(...args: Parameters<typeof mockWorkspaceApp>) {
  await mockWorkspaceApp(...args)
  const [page] = args
  await page.route('**/rest/v1/rpc/get_party_run_weekly', route => route.fulfill({ json: {
    opted_in: false, maps: 0, sessions: 0, pending_session_ids: [],
  } }))
  await page.route('**/rest/v1/rpc/get_party_run_pilot', route => route.fulfill({ json: {
    map_tier: null, activity: null, party_size: null, opted_in: false, can_classify: true,
  } }))
  await page.route('**/rest/v1/rpc/get_party_run_valuation', route => route.fulfill({ json: null }))
}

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
const earlierStart = timestamp('17:01:03')
const earlierFinish = timestamp('17:04:03')
const importedSummary: PartyRunLogReview = {
  version: 1,
  source: 'client_log',
  maps: [
    { area: 'MapWorldsStrand', area_level: 83, visits: [{ started_at: importedStart, ended_at: timestamp('19:01:03') }] },
    { area: 'MapWorldsDunes', area_level: 83, visits: [{ started_at: timestamp('19:04:03'), ended_at: importedFinish }] },
  ],
}
const earlierSummary: PartyRunLogReview = {
  version: 1,
  source: 'client_log',
  maps: [{
    area: 'MapWorldsBeach', area_level: 80,
    visits: [
      { started_at: earlierStart, ended_at: timestamp('17:02:03') },
      { started_at: timestamp('17:03:03'), ended_at: earlierFinish },
    ],
  }],
}

test('an organizer can save and revisit either detected mapping block without choosing party members', async ({ page, hasTouch }) => {
  await mockApp(page, 'poe1')
  await mockRoster(page)
  const savedRuns: PartyRunSession[] = []
  const runWrites: string[] = []
  let failedImportId: string | undefined
  page.on('request', request => {
    if (/\/rpc\/(start_party_run_session|import_party_run_session|save_party_run_review)$/.test(request.url())) {
      runWrites.push(request.url().split('/').pop() ?? '')
    }
  })
  await page.route('**/rest/v1/rpc/list_party_run_sessions', route => route.fulfill({ json: savedRuns }))
  await page.route('**/rest/v1/rpc/import_party_run_session', route => {
    const body = route.request().postDataJSON()
    const earlier = savedRuns.length === 0
    expect(body).toEqual({
      p_group_id: groupId,
      p_session_id: expect.any(String),
      p_started_at: earlier ? earlierStart : importedStart,
      p_finished_at: earlier ? earlierFinish : importedFinish,
      p_summary: earlier ? earlierSummary : importedSummary,
    })
    if (earlier && !failedImportId) {
      failedImportId = body.p_session_id
      return route.fulfill({ status: 503, json: { message: 'Save unavailable. Try again.' } })
    }
    if (earlier) expect(body.p_session_id).toBe(failedImportId)
    const run: PartyRunSession = {
      id: earlier ? body.p_session_id : '30000000-0000-0000-0000-000000000091',
      ...runWorkspace, recorder_id: userId, participant_ids: [userId],
      strategy_context: null, started_at: body.p_started_at, finished_at: body.p_finished_at,
      status: 'completed', review_summary: body.p_summary,
    }
    savedRuns.unshift(run)
    if (!earlier) savedRuns.unshift({
      ...run,
      id: '30000000-0000-0000-0000-000000000092',
      review_summary: { ...importedSummary, maps: importedSummary.maps.slice(0, 1) },
    })
    return route.fulfill({ json: run })
  })
  await page.route('**/rest/v1/rpc/list_party_run_contributions', (route) => {
    expect(route.request().postDataJSON()).toEqual({ p_session_id: savedRuns[savedRuns.length - 1]?.id })
    return route.fulfill({ json: [] })
  })

  await page.goto('/dashboard/runs')
  await expect(page.getByRole('region', { name: 'Run history' })).toContainText('No saved runs yet')
  await page.getByRole('button', { name: 'Import log' }).click()
  const importer = page.getByRole('region', { name: 'Import a party run' })
  const input = importer.getByLabel('Select Client.txt')
  await expect(importer.getByRole('checkbox')).toHaveCount(0)
  await input.setInputFiles(clientLog(['19:00:00', '@From FixturePrivateCharacter: discarded chat']))
  await expect(importer.getByRole('alert')).toContainText('No supported area events were found')
  await expect(importer.getByRole('button', { name: 'Save run recap' })).toHaveCount(0)

  const fixture = clientLog(
    ['17:01:02', 'Generating level 80 area "MapWorldsBeach" with seed 987654321', 'DEBUG'],
    ['17:01:03', ': You have entered Beach.'],
    ['17:02:03', ': You have entered Hideout.'],
    ['17:03:02', 'Generating level 80 area "MapWorldsBeach" with seed 987654321', 'DEBUG'],
    ['17:03:03', ': You have entered Beach.'],
    ['17:04:03', ': You have entered Hideout.'],
    ['19:00:02', 'Generating level 83 area "MapWorldsStrand" with seed 123456789', 'DEBUG'],
    ['19:00:03', ': You have entered Strand.'],
    ['19:00:04', '@From FixturePrivateCharacter: discarded chat'],
    ['19:01:03', ': You have entered Hideout.'],
    ['19:04:02', 'Generating level 83 area "MapWorldsDunes" with seed 234567891', 'DEBUG'],
    ['19:04:03', ': You have entered Dunes.'],
    ['19:05:03', ': You have entered Hideout.'],
  )
  const dataTransfer = await page.evaluateHandle(({ text, name, mimeType }) => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([text], name, { type: mimeType }))
    return transfer
  }, { text: fixture.buffer.toString(), name: fixture.name, mimeType: fixture.mimeType })
  await importer.getByText('Drop Client.txt here', { exact: true }).dispatchEvent('drop', { dataTransfer })
  await dataTransfer.dispose()

  await expect(importer.getByRole('heading', { name: 'Review detected maps' })).toBeFocused()
  const detectedTimes = importer.getByRole('group', { name: 'Detected run window' }).locator('time')
  await expect(detectedTimes.first()).toHaveAttribute('datetime', importedStart)
  await expect(detectedTimes.last()).toHaveAttribute('datetime', importedFinish)
  const detectedSession = importer.getByLabel('Detected session')
  await expect(detectedSession).toHaveValue('0')
  const breakdown = importer.getByRole('region', { name: 'Map breakdown' })
  await expect(breakdown.getByRole('listitem')).toHaveText([/Strand.*Area level 83/, /Dunes.*Area level 83/])
  await expect(importer.getByText('Map activity', { exact: true })).toBeVisible()

  await importer.getByLabel('Change file').setInputFiles({ name: 'wrong.csv', mimeType: 'text/csv', buffer: Buffer.from('not a log') })
  await expect(importer.getByRole('alert')).toContainText('Choose a .txt file')
  await expect(importer.getByRole('button', { name: 'Save run recap' })).toHaveCount(0)
  await input.setInputFiles(fixture)
  await expect(detectedSession).toHaveValue('0')
  await detectedSession.selectOption('1')
  await expect(detectedTimes.first()).toHaveAttribute('datetime', earlierStart)
  await expect(detectedTimes.last()).toHaveAttribute('datetime', earlierFinish)
  await expect(breakdown).toContainText('Area level 80')
  await expect(breakdown).toContainText('1 return visit')
  const timeline = importer.getByRole('slider', { name: 'Map activity timeline' })
  const mapRow = breakdown.getByRole('button', { name: /2 visits/ })
  const details = importer.getByRole('region', { name: 'Timeline details' })
  if ((page.viewportSize()?.width ?? 1280) >= 1024) {
    const plot = await timeline.boundingBox()
    expect(plot).not.toBeNull()
    await timeline.hover({ position: { x: plot!.width / 2, y: plot!.height / 2 } })
    await expect(details).toContainText('Outside tracked visits')
  }
  if (hasTouch) await timeline.tap()
  else await timeline.click()
  await expect(timeline).toHaveCSS('outline-style', 'none')
  await expect(timeline).toHaveCSS('stroke', 'none')
  await timeline.press('Home')
  await expect(timeline).toHaveCSS('stroke-dasharray', '4px, 3px')
  await expect(timeline).toHaveAttribute('aria-valuetext', /Beach/)
  await timeline.press('ArrowRight')
  await expect(details).toContainText('Area level 80')
  await timeline.press('Enter')
  await expect(mapRow).toHaveAttribute('aria-pressed', 'true')
  const visits = breakdown.getByRole('region', { name: 'Map visits' })
  await expect(visits.locator('time[datetime="2026-11-28T17:03:03.000Z"]')).toBeVisible()
  await expect(importer.locator('.runs-profile-visit--active path')).toHaveCount(2)
  expect(runWrites).toEqual([])
  await importer.getByRole('button', { name: 'Save run recap' }).click()
  await expect(importer.getByRole('alert')).toContainText('Save unavailable. Try again.')
  await expect(detectedSession).toHaveValue('1')
  await expect(breakdown).toContainText('Area level 80')
  await importer.getByRole('button', { name: 'Save run recap' }).click()

  const history = page.getByRole('region', { name: 'Run history' })
  const selected = history.getByRole('article', { name: 'Selected run recap' })
  await expect(selected).toContainText('Area level 80')
  await expect(selected.getByRole('heading', { name: 'Party mapping' })).toBeFocused()
  await expect(selected.getByRole('status')).toHaveText('Run recap saved.')
  await expect(page).toHaveURL(new RegExp(`run=${failedImportId}$`))
  await expect(importer).toHaveCount(0)
  const mobile = (page.viewportSize()?.width ?? 1280) < 1024
  if (mobile) await selected.getByRole('link', { name: 'Run history', exact: true }).click()
  await page.getByRole('button', { name: 'Import log' }).click()
  await input.setInputFiles(fixture)
  await expect(detectedSession).toHaveValue('0')
  await importer.getByRole('button', { name: 'Save run recap' }).click()
  await expect(selected.getByRole('region', { name: 'Map breakdown' })).toContainText('Dunes')
  await expect(page).toHaveURL(/run=30000000-0000-0000-0000-000000000091$/)
  if (mobile) await selected.getByRole('link', { name: 'Run history', exact: true }).click()
  const saved = history.getByRole('list', { name: 'Saved runs' }).getByRole('link')
  await expect(saved).toHaveCount(3)
  if (mobile) await expect(saved.nth(1)).toBeFocused()
  await saved.last().click()
  await expect(selected.getByRole('region', { name: 'Map breakdown' })).toContainText('Beach')
  expect(runWrites).toEqual(['import_party_run_session', 'import_party_run_session', 'import_party_run_session'])
  await history.getByRole('link', { name: 'Compare teammate logs' }).click()
  await expect(history.getByRole('list', { name: 'Member log comparison' })).toContainText('Recorder')
  await expect(history.getByRole('button', { name: 'Add my log' })).toHaveCount(0)
})

test('a teammate compares their own overlapping map visits without sending the log file', async ({ page }) => {
  await mockApp(page, 'poe1', [], { membershipRole: 'viewer' })
  await mockRoster(page, teammateId)
  let run: PartyRunSession = {
    id: '30000000-0000-0000-0000-000000000001', ...runWorkspace, recorder_id: teammateId,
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
          { area: 'MapWorldsStrand', area_level: 83, visits: [{ started_at: importedStart, ended_at: timestamp('19:00:33') }] },
          { area: 'MapWorldsBeach', area_level: 83, visits: [{ started_at: timestamp('19:04:15'), ended_at: timestamp('19:04:45') }] },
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
  await history.getByRole('list', { name: 'Saved runs' }).getByRole('link').first().click()
  await history.getByRole('link', { name: 'Compare teammate logs' }).click()
  await expect(history.getByRole('region', { name: 'Map breakdown' })).toHaveCount(0)
  await expect(page).toHaveURL(/view=compare/)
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
  await expect(history.getByRole('figure', { name: 'Map activity' })).toContainText(/Time in maps\s*1 min/)
  expect(contributions).toEqual([])
  await history.getByRole('button', { name: 'Add log to recap' }).click()
  await expect(memberLogs.getByRole('listitem')).toHaveCount(2)
  await expect(memberLogs.getByRole('listitem').filter({ hasText: 'Teammate' })).toContainText('1 candidate match · 30 sec overlap')
  const overlapMarks = memberLogs.locator('.run-compare-overlap path')
  await expect(overlapMarks).toHaveCount(2)
  const overlapShares = await overlapMarks.evaluateAll(marks => marks.map(mark => {
    const path = mark as SVGGraphicsElement
    return path.getBBox().width / path.ownerSVGElement!.viewBox.baseVal.width
  }))
  for (const share of overlapShares) expect(share).toBeCloseTo(0.1, 2)
  const referenceLane = memberLogs.getByRole('slider', { name: 'Recorder timeline' })
  const box = await referenceLane.boundingBox()
  expect(box).not.toBeNull()
  const point = { x: box!.width * 0.05, y: box!.height / 2 }
  if ((page.viewportSize()?.width ?? 1280) < 1024) await referenceLane.tap({ position: point })
  else await referenceLane.click({ position: point })
  await expect(memberLogs.locator('.run-chart-cursor')).toHaveCount(2)
  await expect(history.getByRole('region', { name: 'Shared timeline details' })).toContainText('Candidate overlap')
  await referenceLane.press('Escape')
  await expect(memberLogs.locator('.run-chart-cursor')).toHaveCount(0)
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
      id: body.p_session_id, ...runWorkspace, recorder_id: userId,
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
          area_level: 83,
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
  await expect(page.getByRole('heading', { name: 'Run history' })).toBeVisible()
  await page.getByRole('button', { name: timedRun }).click()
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
  await expect(page.getByRole('figure', { name: 'Map activity' })).toContainText(/Time in maps\s*1 min/)
  await page.getByRole('button', { name: 'Save run recap' }).click()
  await expect(page.getByRole('region', { name: 'Run history' }).getByRole('figure', { name: 'Map activity' }))
    .toContainText(/Time in maps\s*1 min/)
})

for (const game of ['poe1', 'poe2'] as const) {
  test(`a one-member ${game} workspace can start and save a manual recap`, async ({ page }) => {
    const workspace = game === 'poe1' ? { ...covensWorkspace, is_solo: true } : {
      ...covensWorkspace, id: poe2GroupId, game, league: 'Fixture League 2',
    }
    await mockApp(page, 'poe1', [], { workspaces: [workspace] })
    let run: PartyRunSession | undefined
    const unexpectedRequests: string[] = []
    page.on('request', request => {
      const url = request.url()
      if (url.endsWith('/party_run_pilot_enabled') ||
        (game === 'poe2' && /\/rpc\/(import_party_run_session|get_party_run_weekly|get_party_run_pilot)$/.test(url))) {
        unexpectedRequests.push(url)
      }
    })
    await page.route('**/rest/v1/rpc/list_party_run_sessions', route => route.fulfill({ json: run ? [run] : [] }))
    await page.route('**/rest/v1/rpc/start_party_run_session', route => {
      const body = route.request().postDataJSON()
      expect(body.p_participant_ids).toEqual([userId])
      expect(body.p_recorder_id).toBe(userId)
      expect(body.p_group_id).toBe(workspace.id)
      run = {
        id: body.p_session_id, group_id: workspace.id, game, league: workspace.league, recorder_id: userId,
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
    await expect(page.getByRole('heading', { name: 'Run history' })).toBeVisible()
    if (game === 'poe2') await expect(page.getByRole('button', { name: 'Import log' })).toHaveCount(0)
    await page.getByRole('button', { name: timedRun }).click()
    await expect(page.getByRole('checkbox', { name: 'Fixture Player' })).toBeChecked()
    await page.getByRole('button', { name: 'Start run', exact: true }).click()
    await page.getByRole('button', { name: 'Finish run' }).click()
    if (game === 'poe1') {
      await page.getByRole('button', { name: 'Enter a manual recap' }).click()
    } else {
      await expect(page.getByLabel('Select Client.txt')).toHaveCount(0)
    }
    await page.getByLabel('Maps played').fill('2')
    await page.getByLabel('Minutes in maps').fill('8')
    await page.getByRole('button', { name: 'Save manual recap' }).click()
    await expect(page.getByRole('region', { name: 'Run history' }).getByText('2 maps · 8 minutes in maps · Manual recap')).toBeVisible()
    expect(unexpectedRequests).toEqual([])
  })
}

test('viewers see where run recaps appear and who can record', async ({ page }) => {
  await mockApp(page, 'poe1', [], { membershipRole: 'viewer' })
  await page.goto('/dashboard/runs')
  await expect(page.getByText(/admin or editor can .*run/i)).toBeVisible()
  await expect(page.getByRole('region', { name: 'Run history' }).getByText(/saved recaps will appear/i)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start run', exact: true })).toHaveCount(0)
})

test('returning from a recap restores the selected history row', async ({ page }) => {
  await mockApp(page, 'poe1')
  const history = Array.from({ length: 20 }, (_, index): PartyRunSession => ({
    id: `30000000-0000-0000-0000-${String(index + 1).padStart(12, '0')}`,
    ...runWorkspace,
    recorder_id: userId,
    participant_ids: [userId],
    strategy_context: null,
    started_at: runStart,
    finished_at: runFinish,
    status: 'completed',
    review_summary: { version: 1, source: 'manual', reported_map_count: index + 1, reported_minutes: 8 },
  }))
  await page.route('**/rest/v1/rpc/list_party_run_sessions', route => route.fulfill({ json: history }))
  await page.goto('/dashboard/runs')

  const row = page.getByRole('list', { name: 'Saved runs' }).getByRole('link', { name: /15 maps/ })
  await row.scrollIntoViewIfNeeded()
  const position = await row.evaluate(element => element.closest('.workspace-reading')?.scrollTop)
  await row.click()
  await expect(page.getByRole('article', { name: 'Selected run recap' })).toContainText('15 maps · 8 minutes')
  await page.goBack()

  await expect(row).toBeFocused()
  await expect.poll(() => row.evaluate(element => element.closest('.workspace-reading')?.scrollTop)).toBe(position)
})
