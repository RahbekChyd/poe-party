import { describe, expect, it } from 'vitest'
import { getLoginHref, resolvePostLoginTarget } from './auth-redirect'

describe('post-login targets', () => {
  it('preserves public Finder listings and private dashboard paths', () => {
    const listing = '/party-finder/13400000-0000-0000-0000-000000000001'
    const dashboard = '/dashboard/economy?tab=history#summary'
    expect(resolvePostLoginTarget(listing)).toBe(listing)
    expect(resolvePostLoginTarget(dashboard)).toBe(dashboard)
    expect(new URL(getLoginHref(listing), window.location.origin).searchParams.get('next')).toBe(listing)
  })

  it.each([
    'https://other.invalid/app',
    '//other.invalid/app',
    '/\\other.invalid/app',
    '/\t/other.invalid/app',
    '/path/..//other.invalid/app',
    '/auth/../auth/callback',
  ])('falls back to the dashboard for an unsafe destination %j', target => {
    expect(resolvePostLoginTarget(target)).toBe('/dashboard')
  })
})
