import { expect, groupId, test, userId } from './fixture'
import { covensWorkspace, mockApp } from './ui-data'
import type { PartyRunSession } from '../../src/components/party-runs/usePartyRuns'

const teammateId = '10000000-0000-0000-0000-000000000022'
const runStart = new Date(2026, 10, 28, 19, 0).toISOString()
const runFinish = new Date(2026, 10, 28, 19, 10).toISOString()

test('a party records and reviews a run without sending the client log', async ({ page }) => {
  await mockApp(page, 'poe1')
  let run: PartyRunSession | undefined
  await page.route('**/rest/v1/group_members?*', (route) => {
    if (new URL(route.request().url()).searchParams.get('select')?.includes('group:groups')) {
      return route.fallback()
    }
    return route.fulfill({ json: [
      { role: 'admin', gameplay_role: 'Carry', user: { id: userId, display_name: 'Recorder' } },
      { role: 'editor', gameplay_role: 'Aurabot', user: { id: teammateId, display_name: 'Teammate' } },
    ] })
  })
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
            started_at: new Date(2026, 10, 28, 19, 0, 3).toISOString(),
            ended_at: new Date(2026, 10, 28, 19, 1, 3).toISOString(),
          }],
        }],
      },
    })
    run = { ...run, status: 'completed', review_summary: body.p_summary }
    return route.fulfill({ json: run })
  })

  await page.goto('/dashboard/runs')
  await expect(page.getByRole('heading', { name: 'Record your first run' })).toBeVisible()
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
  await expect(page.getByText(/Client\.txt.*manual/i)).toBeVisible()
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
  await expect(page.getByText(/admin or editor can start a run/i)).toBeVisible()
  await expect(page.getByRole('region', { name: 'Run history' }).getByText(/saved recaps will appear/i)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start run', exact: true })).toHaveCount(0)
})
