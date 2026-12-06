import { expect, groupId, test, userId } from './fixture'
import { mockApp } from './ui-data'

test('member roles and PoB codes save on blur, with each code written independently', async ({ page }) => {
  await mockApp(page, 'poe1')
  let gameplayRole: string | null = null
  const member = {
    id: userId,
    display_name: 'Fixture Player',
    poe_account_name: 'Fixture#0001',
    pob_code: 'old-main',
    pob_support_code: 'old-support' as string | null,
  }
  const roleWrites: unknown[] = []
  const pobWrites: unknown[] = []
  let rejectNextRole = false

  await page.route('**/rest/v1/group_members?*', (route) => {
    if (new URL(route.request().url()).searchParams.get('select')?.includes('group:groups')) {
      return route.fallback()
    }
    return route.fulfill({ json: [{ role: 'admin', gameplay_role: gameplayRole, user: member }] })
  })
  await page.route('**/rest/v1/rpc/set_party_gameplay_role', (route) => {
    const body = route.request().postDataJSON()
    roleWrites.push(body)
    if (rejectNextRole) {
      rejectNextRole = false
      return route.fulfill({ status: 500, json: { message: 'Fixture save failure' } })
    }
    gameplayRole = body.p_gameplay_role || null
    return route.fulfill({ json: gameplayRole })
  })
  await page.route('**/rest/v1/users?*', (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback()
    const body = route.request().postDataJSON()
    pobWrites.push(body)
    Object.assign(member, body)
    return route.fulfill({ json: [{ id: userId }] })
  })

  await page.goto('/dashboard/members')
  const role = page.getByRole('textbox', { name: 'Gameplay role' })
  const pageHeading = page.getByRole('heading', { name: 'Members', level: 1 })
  await role.fill(' Aurabot ')
  expect(roleWrites).toHaveLength(0)
  await pageHeading.click()
  await expect(page.getByText('Aurabot', { exact: true })).toBeVisible()
  expect(roleWrites).toEqual([{ p_group_id: groupId, p_member_id: userId, p_gameplay_role: 'Aurabot' }])

  rejectNextRole = true
  await role.fill('Support')
  await pageHeading.click()
  await expect(page.getByRole('alert')).toContainText('Couldn’t save Gameplay role')
  await expect(role).toHaveValue('Support')
  await role.focus()
  await role.press('Tab')
  const retry = page.getByRole('button', { name: 'Retry saving Gameplay role' })
  await expect(retry).toBeFocused()
  expect(roleWrites).toHaveLength(2)
  await retry.press('Enter')
  await expect(page.getByText('Support', { exact: true })).toBeVisible()
  await expect(role).toHaveValue('Support')
  await expect(role).toBeFocused()
  expect(roleWrites).toHaveLength(3)

  const codes = page.getByText('Path of Building codes', { exact: true })
  await codes.click()
  const mainCode = page.getByRole('textbox', { name: 'PoB', exact: true })
  const supportCode = page.getByRole('textbox', { name: 'Party support PoB' })
  await mainCode.fill(' new-main ')
  expect(pobWrites).toHaveLength(0)
  await mainCode.press('Tab')
  await supportCode.fill('')
  await pageHeading.click()
  await expect.poll(() => pobWrites).toEqual([
    { pob_code: 'new-main' },
    { pob_support_code: null },
  ])
  await expect(mainCode).toHaveValue('new-main')
  await expect(supportCode).toHaveValue('')
  await expect(page.getByRole('button', { name: /save role|save pob codes/i })).toHaveCount(0)
})
