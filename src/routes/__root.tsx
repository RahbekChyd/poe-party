import { createRootRoute, Outlet, redirect } from '@tanstack/react-router'
import { DocumentHead } from '../components/layout/DocumentHead'
import { supabase } from '../lib/supabase'
import { getLoginHref, resolvePostLoginTarget } from '../lib/auth-redirect'
import {
  DEFAULT_SEO_DESCRIPTION,
  SITE_NAME,
  createSeoHead,
  organizationJsonLd,
  softwareApplicationJsonLd,
} from '../lib/seo'
export const Route = createRootRoute({
  head: () =>
    createSeoHead({
      title: `${SITE_NAME} - Path of Exile group tools`,
      description: DEFAULT_SEO_DESCRIPTION,
      path: '/',
      jsonLd: [organizationJsonLd, softwareApplicationJsonLd],
      includeCanonical: false,
    }),
  beforeLoad: async ({ location }) => {
    const {
      data: { session },
    } = await supabase.auth.getSession()

    const isPublicRoute =
      location.pathname === '/' ||
      location.pathname.startsWith('/auth') ||
      location.pathname.startsWith('/legal') ||
      location.pathname.startsWith('/preview') ||
      location.pathname === '/party-finder' ||
      location.pathname.startsWith('/party-finder/') ||
      location.pathname === '/party-rankings' ||
      location.pathname.startsWith('/tools') ||
      location.pathname.startsWith('/poe-strategies')

    if (!session && !isPublicRoute) {
      if (location.pathname === '/dashboard' || location.pathname.startsWith('/dashboard/')) {
        throw redirect({ href: getLoginHref(location.href) })
      }
      throw redirect({ to: '/preview' })
    }

    if (session && !isPublicRoute) {
      // Validate the JWT against the auth server to catch stale tokens
      // (e.g. after a DB reset where auth.users was wiped)
      const { error } = await supabase.auth.getUser()
      if (error) {
        await supabase.auth.signOut()
        throw redirect({ href: getLoginHref(location.href) })
      }
    }

    if (session && location.pathname === '/auth/login') {
      const { searchParams } = new URL(location.href, window.location.origin)
      throw redirect({ href: resolvePostLoginTarget(searchParams.get('next')) })
    }
  },
  component: () => (
    <>
      <DocumentHead />
      <Outlet />
    </>
  ),
})
