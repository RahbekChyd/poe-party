import { useMemo, useState } from 'react'
import { Button } from '@heroui/react/button'
import { Chip } from '@heroui/react/chip'
import { Sword } from 'lucide-react'
import { Link } from '@tanstack/react-router'
import { useGroupStore } from '../../store/group-store'
import { useGearSuggestions, type GearSuggestion } from '../../hooks/useGear'
import { useActiveGroupContext, useGroupMembers, useMyGroupRole } from '../../hooks/useGroups'
import { CreateGearSuggestionModal } from './CreateGearSuggestionModal'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { IMPORTANCE_CHIP, STATUS_COLOR } from '../../lib/constants'
import { getAvatarColor } from '../../lib/utils'
import { CardListSkeleton } from '../layout/Skeletons'
import { UserAvatar } from '../ui/heroui-native'
import { PoeItemImage } from '../shared/PoeItemImage'
import {
  DashboardEmptyState,
  DashboardPage,
  DashboardPageHeader,
} from '../ui/dashboard'
import { QueryStatePanel } from '../ui/QueryStatePanel'
const importanceOrder = { high: 0, medium: 1, low: 2 } as const
function getActionLabel(actionType: GearSuggestion['action_type']): string {
  switch (actionType) {
    case 'passive_node':
      return 'Passive'
    case 'skill_gem':
      return 'Skill gem'
    case 'support_gem':
      return 'Support gem'
    case 'config_change':
      return 'Config'
    case 'reservation_fix':
      return 'Reservation'
    default:
      return 'Gear'
  }
}

function SuggestionRow({ s, showTarget = false }: { s: GearSuggestion; showTarget?: boolean }) {
  const importanceChip = IMPORTANCE_CHIP[s.importance] ?? IMPORTANCE_CHIP.medium

  return (
    <li className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-2 @min-[42rem]:grid-cols-[auto_minmax(0,1fr)_11rem_6rem]">
      {s.item_data?.icon_url ? (
        <PoeItemImage
          src={s.item_data.icon_url}
          className="h-8 w-8 shrink-0"
          loading="lazy"
        />
      ) : (
        <UserAvatar
          src={s.target_user.avatar_url ?? undefined}
          name={s.target_user.display_name ?? s.target_user.poe_account_name}
          size="sm"
          style={{ backgroundColor: getAvatarColor(s.target_user.id, s.target_user.avatar_color) }}
        />
      )}
      <div className="col-span-2 min-w-0 @min-[42rem]:col-span-1">
        <Link
          to="/dashboard/gear/$suggestionId"
          params={{ suggestionId: s.id }}
          className="text-brand-readable inline-flex min-h-11 max-w-full items-center rounded-xs py-1 text-sm font-semibold wrap-anywhere underline underline-offset-4"
        >
          <span className="min-w-0">{s.item_name ?? 'Unnamed suggestion'}</span>
        </Link>
        <p className="text-default-500 text-xs wrap-anywhere">
          {showTarget && <>For {s.target_user.display_name ?? s.target_user.poe_account_name} · </>}
          From {s.suggester.display_name ?? s.suggester.poe_account_name}
        </p>
      </div>
      <div className={`col-start-2 flex min-w-0 flex-wrap gap-1 @min-[42rem]:col-span-1 @min-[42rem]:col-start-3 ${s.item_trade_link ? '' : 'col-span-2'}`}>
        <Chip size="sm" variant="soft">
          {importanceChip.label}
        </Chip>
        <Chip size="sm" color={STATUS_COLOR[s.status]} variant="soft" className="capitalize">
          {s.status}
        </Chip>
        {s.action_type !== 'gear_item' ? (
          <Chip size="sm" variant="soft">
            {getActionLabel(s.action_type)}
          </Chip>
        ) : null}
      </div>
      {s.item_trade_link ? (
        <a
          href={s.item_trade_link}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={s.item_name ? `Trade link for ${s.item_name}` : undefined}
          className="button button--sm button--tertiary col-start-3 min-h-11 justify-self-end @min-[42rem]:col-start-4"
        >
          Trade link
        </a>
      ) : null}
    </li>
  )
}

function SuggestionList({ headingId, title, suggestions, showTarget, className = 'border-divider bg-content1 rounded-lg border' }: {
  headingId: string
  title: string
  suggestions: GearSuggestion[]
  showTarget?: boolean
  className?: string
}) {
  return (
    <section aria-labelledby={headingId} className={className}>
      <h2 id={headingId} className="border-divider text-foreground border-b px-4 py-3 text-sm font-semibold">
        {title}
        {suggestions.length > 0 && (
          <span className="text-default-500 ml-2 font-normal tabular-nums">({suggestions.length})</span>
        )}
      </h2>
      {suggestions.length === 0 ? (
        <p className="text-default-500 px-4 py-3 text-sm">No suggestions for you yet.</p>
      ) : (
        <ul className="divide-divider divide-y">
          {suggestions.map((suggestion) => (
            <SuggestionRow key={suggestion.id} s={suggestion} showTarget={showTarget} />
          ))}
        </ul>
      )}
    </section>
  )
}

export function GearPage() {
  const activeGroupId = useGroupStore((s) => s.activeGroupId)
  const { capabilities } = useActiveGroupContext(activeGroupId)
  const { data: suggestions, isLoading, isError, refetch } = useGearSuggestions(activeGroupId)
  const { data: members, isLoading: membersLoading } = useGroupMembers(activeGroupId)
  const myRole = useMyGroupRole(activeGroupId)
  const [createOpen, setCreateOpen] = useState(false)
  const { data: currentUser } = useCurrentUser()
  const currentUserId = currentUser?.id ?? null

  const sortedSuggestions = useMemo(() => {
    return [...(suggestions ?? [])].sort((a, b) => {
      const importanceDiff = importanceOrder[a.importance] - importanceOrder[b.importance]
      if (importanceDiff !== 0) return importanceDiff
      return a.created_at < b.created_at ? 1 : -1
    })
  }, [suggestions])

  const forMe = sortedSuggestions.filter((s) => s.target_user_id === currentUserId)
  const forOthers = sortedSuggestions.filter((s) => s.target_user_id !== currentUserId)

  return (
    <DashboardPage className="@container">
      <DashboardPageHeader
        title="Gear Planning"
        description={capabilities?.supportsOptimizer ? 'Track suggested upgrades and builds from Analysis.' : 'Track suggested upgrades for your party.'}
        actions={
          <>
            {activeGroupId && (myRole === 'admin' || myRole === 'editor') ? (
              <Button size="sm" className="min-h-11" onPress={() => setCreateOpen(true)}>
                Suggest upgrade
              </Button>
            ) : null}
            {capabilities?.supportsOptimizer && (
              <Link to="/dashboard/analysis" className="button button--sm button--tertiary min-h-11">
                Open Analysis
              </Link>
            )}
          </>
        }
      />

      {isLoading ? (
        <CardListSkeleton rows={4} />
      ) : isError && !suggestions ? (
        <QueryStatePanel kind="error" title="Couldn’t load gear suggestions" description="Try again to load the upgrade queue." onRetry={refetch} />
      ) : !suggestions?.length ? (
        <DashboardEmptyState icon={Sword} tone="arcane">
          No gear suggestions yet.
        </DashboardEmptyState>
      ) : (
        <>
          <SuggestionList headingId="suggestions-for-you" title="Suggestions for you" suggestions={forMe} className="feature-panel" />
          {forOthers.length > 0 ? (
            <SuggestionList headingId="suggestions-for-others" title="Suggestions for others" suggestions={forOthers} showTarget />
          ) : null}
        </>
      )}

      <CreateGearSuggestionModal
        key={activeGroupId}
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        members={members}
        membersLoading={membersLoading}
      />
    </DashboardPage>
  )
}
