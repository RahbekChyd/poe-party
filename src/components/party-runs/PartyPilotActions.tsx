import { Link } from '@tanstack/react-router'
import { useActiveGroupContext } from '../../hooks/useGroups'
import { usePartyFinderGroups, usePartyFinderListings } from '../party-finder/usePartyFinder'
import { usePartyRunPilot, usePartyRuns } from './usePartyRuns'

export function PartyPilotActions() {
  const { groupId, game, isSolo, role } = useActiveGroupContext()
  const { data: enabled } = usePartyRunPilot(game === 'poe1' && !isSolo ? groupId : null)
  const { data: sessions } = usePartyRuns(groupId ?? '', !!enabled)
  const { data: listings } = usePartyFinderListings()
  const { data: recruitingGroups } = usePartyFinderGroups(role === 'admin' && !isSolo)
  const managesListing = role === 'admin' && recruitingGroups?.some((group) => group.id === groupId)
  const finderVisible = managesListing || !!listings?.length
  const openRun = sessions?.find(({ status }) => status === 'active' || status === 'review')
  const canStart = role === 'admin' || role === 'editor'
  if (!enabled && !finderVisible) return null

  return (
    <div className="flex flex-wrap gap-2">
      {enabled ? (
        <Link to="/dashboard/runs" className="button button--primary">
          {openRun?.status === 'review' ? 'Review run' : openRun ? 'View active run' : canStart ? 'Start run' : 'Run history'}
        </Link>
      ) : null}
      {finderVisible ? (
        <Link to="/party-finder" className="button button--secondary">
          {managesListing ? 'Recruit for your party' : 'Find a group'}
        </Link>
      ) : null}
    </div>
  )
}
