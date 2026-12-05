import { createFileRoute } from '@tanstack/react-router'
import { PartyRunsPage } from '../../components/party-runs/PartyRunsPage'

export const Route = createFileRoute('/dashboard/runs')({
  component: PartyRunsPage,
})
