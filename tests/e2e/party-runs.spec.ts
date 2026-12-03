import { expect, groupId, test, userId } from './fixture'
import { mockApp } from './ui-data'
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
  await page.route('**/rest/v1/rpc/party_run_pilot_enabled', (route) => route.fulfill({ json: true }))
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

  await page.goto('/dashboard')
  await page.getByRole('link', { name: 'Start run' }).click()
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

test('Party runs are discoverable before the group has pilot access', async ({ page }) => {
  await mockApp(page, 'poe1')
  await page.goto('/dashboard')
  await page.getByRole('main').getByRole('link', { name: 'Party runs', exact: true }).click()
  await expect(page.getByText('Your party needs an invitation to the run-recording pilot to start and review runs.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start run', exact: true })).toHaveCount(0)
})
