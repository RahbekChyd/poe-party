import { expect, test, userId } from './fixture'
import { covensWorkspace, gearId, mockApp, poe2GroupId } from './ui-data'

const poe2Icon = 'https://web.poecdn.com/gen/image/fixture/widowhail.png'
const tradeLink = 'https://www.pathofexile.com/trade2/search/poe2/Fixture%20League%202/example'

test('PoE2 upgrades use exact-league art and retain manual suggestions and links', async ({ page }) => {
  const poe2Workspace = { ...covensWorkspace, id: poe2GroupId, game: 'poe2', name: 'PoE2 Fixture Party', league: 'Fixture League 2' }
  const poe1Workspace = { ...covensWorkspace, game: 'poe1', league: poe2Workspace.league }
  await mockApp(page, 'poe1', [], { workspaces: [poe1Workspace, poe2Workspace] })

  const requests: { game: string; league: string | null }[] = []
  await page.route('**/api/ninja/*/api/economy/stash/current/item/overview?*', (route) => {
    const url = new URL(route.request().url())
    const game = url.pathname.includes('/poe2/') ? 'poe2' : 'poe1'
    const type = url.searchParams.get('type')
    requests.push({ game, league: url.searchParams.get('league') })
    const lines = type === 'UniqueWeapons'
      ? [{ name: 'Widowhail', baseType: 'Crude Bow', icon: '/gen/image/fixture/widowhail.png', primaryValue: 3 }]
      : type === 'UniqueWeapon'
        ? [{ name: 'The Searing Touch', baseType: 'Long Staff', icon: '/gen/image/fixture/searing.png', chaosValue: 8 }]
        : []
    return route.fulfill({ json: { lines } })
  })

  const person = { id: userId, display_name: 'Fixture Player', poe_account_name: 'Fixture#0001', avatar_url: null, avatar_color: null }
  let row: Record<string, unknown> | null = null
  await page.route('**/rest/v1/gear_suggestions?*', (route) => {
    const request = route.request()
    const query = new URL(request.url()).searchParams
    if (request.method() === 'POST') {
      row = {
        ...request.postDataJSON(), id: gearId, target_user: person, suggester: person,
        action_type: 'gear_item', action_payload: {}, admin_locked: false,
        created_at: '2026-12-11T00:00:00Z', status_note: null,
      }
      return route.fulfill({ json: row })
    }
    if (request.method() === 'PATCH') {
      row = { ...row, ...request.postDataJSON() }
      return route.fulfill({ json: row })
    }
    return route.fulfill({ json: query.has('id') ? row : row ? [row] : [] })
  })

  const openSuggestion = page.getByRole('button', { name: 'Suggest upgrade' })
  const modal = page.getByRole('dialog', { name: 'Suggest an Upgrade' })
  await page.goto('/dashboard/gear')
  await openSuggestion.click()
  await modal.getByRole('combobox', { name: 'Item name' }).fill('The Searing')
  const poe1Option = page.getByRole('option', { name: 'The Searing Touch' })
  await expect(poe1Option).toContainText('8c')
  await poe1Option.click()
  await modal.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: /switch group/i }).click()
  await page.getByRole('menuitemradio', { name: 'PoE2 Fixture Party' }).click()
  await openSuggestion.click()
  await modal.getByRole('button', { name: /\bFor$/ }).click()
  await page.getByRole('option', { name: 'Fixture Player', exact: true }).click()
  const input = modal.getByRole('combobox', { name: 'Item name' })
  await input.fill('Widow')
  const option = page.getByRole('option', { name: 'Widowhail' })
  await expect(option).toContainText('Crude Bow')
  await expect(option.locator('img')).toHaveAttribute('src', poe2Icon)
  await option.click()
  await expect(input).toHaveValue('Widowhail')
  const trade = modal.getByRole('textbox', { name: 'Trade link' })
  await expect(trade).toHaveAttribute('placeholder', /\/trade2\//)
  await trade.fill(tradeLink)
  await modal.getByRole('button', { name: 'Suggest', exact: true }).click()

  const suggestion = page.getByRole('link', { name: 'Widowhail', exact: true })
  await expect(suggestion).toBeVisible()
  const savedArt = suggestion.locator('xpath=ancestor::li').locator('img')
  await expect.poll(() => savedArt.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
  expect(row).toMatchObject({ group_id: poe2GroupId, item_name: 'Widowhail', item_data: { icon_url: poe2Icon }, item_trade_link: tradeLink })
  await suggestion.click()
  const edit = page.getByRole('combobox', { name: 'Item name' })
  await expect(edit).toHaveValue('Widowhail')
  await edit.fill('Manual rare upgrade')
  await edit.press('Tab')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('heading', { name: 'Manual rare upgrade' })).toBeVisible()
  expect(row).toMatchObject({ item_name: 'Manual rare upgrade', item_data: null, item_trade_link: tradeLink })

  expect(requests).toContainEqual({ game: 'poe1', league: 'Standard' })
  expect(requests).toContainEqual({ game: 'poe2', league: poe2Workspace.league })
  expect(requests.filter(({ game }) => game === 'poe2').every(({ league }) => league === poe2Workspace.league)).toBe(true)
})
