import { createFileRoute } from '@tanstack/react-router'
import { PartyFinderListingPage } from '../../../components/party-finder/PartyFinderPage'

export const Route = createFileRoute('/dashboard/party-finder/$listingId')({
  component: WorkspaceListingRoute,
})

function WorkspaceListingRoute() {
  const { listingId } = Route.useParams()
  return <PartyFinderListingPage key={listingId} listingId={listingId} inWorkspace />
}
