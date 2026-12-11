import { createFileRoute } from '@tanstack/react-router'
import { PartyFinderPage } from '../../../components/party-finder/PartyFinderPage'
import { parseFinderSearch } from '../../../components/party-finder/finderNavigation'

export const Route = createFileRoute('/dashboard/party-finder/')({
  validateSearch: parseFinderSearch,
  component: WorkspaceFinderRoute,
})

function WorkspaceFinderRoute() {
  return <PartyFinderPage {...Route.useSearch()} inWorkspace />
}
