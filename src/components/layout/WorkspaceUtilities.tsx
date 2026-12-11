import { useState } from 'react'
import { Avatar } from '@heroui/react/avatar'
import { Dropdown } from '@heroui/react/dropdown'
import { useNavigate } from '@tanstack/react-router'
import { supabase } from '../../lib/supabase'
import { useGroupStore } from '../../store/group-store'
import { useLatestSnapshots } from '../../hooks/useSnapshots'
import { useActiveGroupContext } from '../../hooks/useGroups'
import { useCharacterSyncFlow } from '../../hooks/useCharacterSyncFlow'
import { useSnapshotSchedule } from '../../hooks/useSnapshotSchedule'
import { useSnapshotStore } from '../../store/snapshot-store'
import { useCurrencyStore } from '../../store/currency-store'
import { useCurrentUser, useMyProfile } from '../../hooks/useCurrentUser'
import { useEarlyAccessNoticeStore } from '../../store/early-access-notice-store'
import { hasActiveProAccess, isBillingAvailableForProfile } from '../../lib/billing'
import { cn } from '../../lib/utils'
import { AnalysisNotificationsMenu } from './AnalysisNotificationsMenu'
import type { WorkspaceMenuPlacement } from './WorkspaceFrame'

const utilityIconButton = 'button button--sm button--tertiary button--icon-only grid size-11 shrink-0 place-items-center p-0'
const currencyOrbs = {
  chaos: { label: 'Chaos', url: 'https://web.poecdn.com/image/Art/2DItems/Currency/CurrencyRerollRare.png' },
  divine: { label: 'Divine', url: 'https://web.poecdn.com/image/Art/2DItems/Currency/CurrencyModValues.png' },
}

function CurrencyOrb({ currency }: { currency: keyof typeof currencyOrbs }) {
  const [loaded, setLoaded] = useState(false)
  const { label, url } = currencyOrbs[currency]

  return (
    <>
      <img
        src={url}
        alt=""
        width={24}
        height={24}
        className={cn('col-start-1 row-start-1 size-6 object-contain forced-colors:hidden', !loaded && 'invisible')}
        onLoad={() => setLoaded(true)}
      />
      <span aria-hidden="true" className={cn('col-start-1 row-start-1 text-[0.6875rem] font-semibold', loaded && 'hidden forced-colors:inline')}>
        {label}
      </span>
    </>
  )
}

function CurrencyDisplaySwitch() {
  const { display, toggle } = useCurrencyStore()
  const usesDivine = display === 'divine'

  return (
    <button
      type="button"
      role="switch"
      aria-label="Display amounts in Divine Orbs"
      aria-checked={usesDivine}
      title={usesDivine ? 'Use Chaos Orbs' : 'Use Divine Orbs'}
      className={utilityIconButton}
      onClick={toggle}
    >
      <CurrencyOrb key={display} currency={display} />
    </button>
  )
}

export function WorkspaceUtilities({ placement }: { placement: WorkspaceMenuPlacement }) {
  const navigate = useNavigate()
  const [signOutError, setSignOutError] = useState(false)
  const [isSigningOut, setIsSigningOut] = useState(false)

  const activeGroupId = useGroupStore((s) => s.activeGroupId)
  const { capabilities } = useActiveGroupContext(activeGroupId)
  const { data: snapshots } = useLatestSnapshots(activeGroupId)
  const { isBusy } = useCharacterSyncFlow()
  const { progress } = useSnapshotStore()
  const { countdownLabel, isEligible, mode } = useSnapshotSchedule(activeGroupId)

  const { data: user } = useCurrentUser()
  const currentUserId = user?.id ?? null
  const { data: profile } = useMyProfile()
  const openEarlyAccessNotice = useEarlyAccessNoticeStore((s) => s.open)

  const mySnapshot = snapshots?.find((s) => s.user_id === currentUserId)

  const snapshotAgeMinutes = mySnapshot?.completed_at
    ? Math.floor((Date.now() - new Date(mySnapshot.completed_at).getTime()) / 60000)
    : null

  const handleSignOut = async () => {
    setSignOutError(false)
    setIsSigningOut(true)
    try {
      const { error } = await supabase.auth.signOut()
      if (error) throw error
      await navigate({ to: '/auth/login' })
    } catch {
      setSignOutError(true)
    } finally {
      setIsSigningOut(false)
    }
  }

  const ageLabel =
    snapshotAgeMinutes == null
      ? 'No snapshot'
      : snapshotAgeMinutes < 1
        ? 'just now'
        : snapshotAgeMinutes < 60
          ? `${snapshotAgeMinutes}m ago`
          : `${Math.floor(snapshotAgeMinutes / 60)}h ago`

  const isScheduled = mode === 'mix' && isEligible
  const snapshotStatus = isBusy
    ? progress.message || 'Syncing…'
    : isScheduled && countdownLabel
      ? `Next snapshot: ${countdownLabel}`
      : `Last snapshot: ${ageLabel}`
  const userDisplayName = profile?.display_name ?? profile?.poe_account_name ?? '?'
  const canOpenSupport = hasActiveProAccess(profile) || isBillingAvailableForProfile(profile)

  return (
    <div role="group" aria-label="Workspace utilities" className="relative flex min-w-0 items-center gap-1">
      <CurrencyDisplaySwitch />
      {capabilities?.supportsOptimizer ? (
        <AnalysisNotificationsMenu groupId={activeGroupId} userId={currentUserId} placement={placement} />
      ) : null}
      <Dropdown>
        <Dropdown.Trigger
          aria-label="Account menu"
          className={utilityIconButton}
        >
          <Avatar size="sm">
            <Avatar.Fallback>{userDisplayName.slice(0, 2).toUpperCase()}</Avatar.Fallback>
          </Avatar>
        </Dropdown.Trigger>
        <Dropdown.Popover placement={placement} className="flex min-w-52 max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden">
          <Dropdown.Menu className="min-h-0 scroll-py-1 overflow-y-auto overscroll-contain">
            <Dropdown.Item
              id="profile"
              textValue={userDisplayName}
              className="text-default-500 wrap-anywhere"
              isDisabled
            >
              {userDisplayName}
            </Dropdown.Item>
            {canOpenSupport ? (
              <Dropdown.Item
                id="support"
                textValue="Support PoE Party"
                onAction={() => navigate({ to: '/dashboard/support' })}
              >
                Support PoE Party
              </Dropdown.Item>
            ) : null}
            {capabilities?.supportsStashSnapshots ? (
              <Dropdown.Item
                id="snapshot-status"
                onAction={() => navigate({ to: '/dashboard/economy' })}
              >
                {snapshotStatus}
              </Dropdown.Item>
            ) : null}
            <Dropdown.Item
              id="early-access"
              textValue="Early Access"
              onAction={openEarlyAccessNotice}
            >
              Early Access
            </Dropdown.Item>
            <Dropdown.Item
              id="signout"
              textValue="Sign out"
              className="text-danger"
              isDisabled={isSigningOut}
              onAction={handleSignOut}
            >
              Sign out
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      {signOutError ? (
        <p role="alert" className="workspace-utility-error text-danger text-sm">
          Could not sign out. Open the account menu to try again.
        </p>
      ) : null}
    </div>
  )
}
