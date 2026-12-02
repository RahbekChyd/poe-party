import { createFileRoute } from '@tanstack/react-router'
import { PartyFinderPage } from '../../components/party-finder/PartyFinderPage'
import { createSeoHead } from '../../lib/seo'

export const Route = createFileRoute('/party-finder/')({
  head: () => createSeoHead({
    title: 'Find a group',
    description: 'Browse recruitment listings for Path of Exile farming parties.',
    path: '/party-finder',
    noIndex: true,
  }),
  component: PartyFinderPage,
})
