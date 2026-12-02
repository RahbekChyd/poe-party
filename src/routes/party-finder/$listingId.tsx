import { createFileRoute } from '@tanstack/react-router'
import { PartyFinderListingPage } from '../../components/party-finder/PartyFinderPage'
import { createSeoHead } from '../../lib/seo'

export const Route = createFileRoute('/party-finder/$listingId')({
  head: ({ params }) => createSeoHead({
    title: 'Party recruitment',
    description: 'View a Path of Exile group’s open farming roles.',
    path: `/party-finder/${encodeURIComponent(params.listingId)}`,
    noIndex: true,
  }),
  component: ListingRoute,
})

function ListingRoute() {
  const { listingId } = Route.useParams()
  return <PartyFinderListingPage key={listingId} listingId={listingId} />
}
