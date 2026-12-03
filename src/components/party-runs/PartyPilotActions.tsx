import { Link } from '@tanstack/react-router'
import { useActiveGroupContext } from '../../hooks/useGroups'
import { usePartyFinderGroups } from '../party-finder/usePartyFinder'
import { usePartyRunPilot, usePartyRuns } from './usePartyRuns'

export function PartyPilotActions() {
  const { groupId, game, isSolo, role } = useActiveGroupContext()
  const showRuns = game === 'poe1' && !isSolo
  const { data: enabled } = usePartyRunPilot(showRuns ? groupId : null)
  const { data: sessions } = usePartyRuns(groupId ?? '', !!enabled)
  const { data: recruitingGroups } = usePartyFinderGroups(role === 'admin' && !isSolo)
  const managesListing = role === 'admin' && recruitingGroups?.some((group) => group.id === groupId)
  const openRun = sessions?.find(({ status }) => status === 'active' || status === 'review')
  const canStart = role === 'admin' || role === 'editor'

  return (
    <div className="flex flex-wrap gap-2">
      {enabled ? (
        <Link to="/dashboard/runs" className="button button--primary">
          {openRun?.status === 'review' ? 'Review run' : openRun ? 'View active run' : canStart ? 'Start run' : 'Run history'}
        </Link>
      ) : null}
      {!enabled && showRuns && (
        <Link to="/dashboard/runs" className="button button--secondary">Party runs</Link>
      )}
      <Link to="/party-finder" className="button button--secondary">
        {managesListing ? 'Recruit for your party' : 'Find a party'}
      </Link>
    </div>
  )
}
