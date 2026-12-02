import { createFileRoute, redirect } from '@tanstack/react-router'
import { ProductHomePage } from '../components/home/ProductHomePage'
import { supabase } from '../lib/supabase'
import { createPublicSeoHead } from '../lib/public-seo-head'
import { organizationJsonLd, softwareApplicationJsonLd } from '../lib/seo'

export const Route = createFileRoute('/')({
  head: () =>
    createPublicSeoHead('/', {
      jsonLd: [organizationJsonLd, softwareApplicationJsonLd],
    }),
  beforeLoad: async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession()

    if (session) throw redirect({ to: '/dashboard' })
  },
  component: ProductHomePage,
})
