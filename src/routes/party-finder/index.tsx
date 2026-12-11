import { createFileRoute } from '@tanstack/react-router'
import { PartyFinderPage } from '../../components/party-finder/PartyFinderPage'
import { parseFinderSearch } from '../../components/party-finder/finderNavigation'
import { createSeoHead } from '../../lib/seo'

export const Route = createFileRoute('/party-finder/')({
  validateSearch: parseFinderSearch,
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
