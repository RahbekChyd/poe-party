import { createFileRoute, redirect } from '@tanstack/react-router'
import { z } from 'zod'
import { PartyRunsPage } from '../../components/party-runs/PartyRunsPage'
import { partyRunsEnabled } from '../../lib/party-runs-availability'

export const Route = createFileRoute('/dashboard/runs')({
  beforeLoad: () => {
    if (!partyRunsEnabled) throw redirect({ to: '/dashboard', replace: true })
  },
  validateSearch: z.object({
    run: z.guid().optional().catch(undefined),
    view: z.enum(['compare', 'compare-runs']).optional().catch(undefined),
    against: z.guid().optional().catch(undefined),
  }),
  component: PartyRunsRoute,
})

function PartyRunsRoute() {
  const { run, view, against } = Route.useSearch()
  return <PartyRunsPage selectedId={run} compare={view === 'compare'}
    compareRuns={view === 'compare-runs'} comparisonId={against} />
}
