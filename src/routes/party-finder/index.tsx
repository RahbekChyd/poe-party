import { createFileRoute } from '@tanstack/react-router'
import { PartyFinderPage } from '../../components/party-finder/PartyFinderPage'
import { createSeoHead } from '../../lib/seo'

export const Route = createFileRoute('/party-finder/')({
  validateSearch: (search: Record<string, unknown>): { view?: 'recruitment'; tab?: 'sent' | 'received' } => ({
    view: search.view === 'recruitment' ? 'recruitment' : undefined,
    tab: search.tab === 'sent' || search.tab === 'received' ? search.tab : undefined,
  }),
  head: () => createSeoHead({
    title: 'Find a party',
    description: 'Browse recruitment listings for Path of Exile farming parties.',
    path: '/party-finder',
    noIndex: true,
  }),
  component: FinderRoute,
})

function FinderRoute() {
  return <PartyFinderPage {...Route.useSearch()} />
}
