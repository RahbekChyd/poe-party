import { CheckCircle2, Copy, Globe2, Sparkles, Users } from 'lucide-react'
import { createContext, useContext, useMemo, useState } from 'react'
import { Button } from '@heroui/react/button'
import { Chip } from '@heroui/react/chip'
import { Modal } from '@heroui/react/modal'
import { Spinner } from '@heroui/react/spinner'
import { ToggleButton } from '@heroui/react/toggle-button'
import { ToggleButtonGroup } from '@heroui/react/toggle-button-group'
import { Tooltip } from '@heroui/react/tooltip'
import type {
  CharacterProfileItem,
  CharacterProfileSnapshot,
  CharacterProfileVisibility,
} from '../../lib/character-profile'
import { addPassiveTreeProfileContext, buildAtlasTreeUrl, buildPassiveTreeUrl, countPassiveTreeClusterJewels, EQUIPMENT_SLOT_ORDER, formatRelativeTimestamp, getAscendancyLabel, getCharacterClassId, getCharacterProfileSlotLabel, getFrameTypeLabel, hasPassiveTreeClusterSubgraphs } from '../../lib/character-profile'
import { getPoeGameCapabilities, type PoeGame } from '../../lib/poe-game'
import { indexItems, matchIdlessSkill, profileItemName, recoverPoe1Equipment } from '../../lib/item-presentation'
import { useActiveGroupContext } from '../../hooks/useGroups'
import { NativeCheckbox } from '../ui/heroui-native'
import { PoeItemImage } from '../shared/PoeItemImage'
import { ItemPopup } from './ItemPopup'

const ProfileItems = createContext<{ game: PoeGame; rawItems: ReadonlyMap<string, unknown>; rawSkills?: unknown }>({
  game: 'poe1',
  rawItems: new Map(),
})

function SectionTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <p className="text-foreground text-sm font-medium">{title}</p>
        {subtitle ? <p className="text-default-400 text-xs">{subtitle}</p> : null}
      </div>
    </div>
  )
}

function TreeSection({
  title,
  hashCount,
  url,
  subtitle,
  linkHint,
}: {
  title: string
  hashCount: number
  url: string | null
  subtitle: string
  linkHint?: string | null
}) {
  const [copyFeedback, setCopyFeedback] = useState('')

  async function copyTreeLink() {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      setCopyFeedback('Tree link copied')
    } catch {
      setCopyFeedback('Couldn’t copy the tree link')
    }
  }

  return (
    <div className="rounded-large border border-divider bg-default-50/60 p-4">
      <SectionTitle title={title} subtitle={subtitle} />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Chip size="sm" variant="soft">
            {hashCount} allocated
          </Chip>
          {!hashCount && <span className="text-default-400 text-xs">No stored nodes yet.</span>}
          {hashCount > 0 && linkHint ? (
            <span className="text-default-400 text-xs">{linkHint}</span>
          ) : null}
        </div>
        {url ? (
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="tertiary"
              isIconOnly
              aria-label={`Copy ${title.toLowerCase()} link`}
              onPress={() => void copyTreeLink()}
            >
              <Copy size={12} />
            </Button>
            <a href={url} target="_blank" rel="noopener noreferrer" className="button button--sm button--tertiary">
              Open official tree
            </a>
          </div>
        ) : (
          <span className="text-default-400 text-xs">No tree link available</span>
        )}
      </div>
      <p role="status" className="text-default-600 text-xs">{copyFeedback}</p>
    </div>
  )
}

function readTreeVersion(rawCharacter: Record<string, unknown>): string | null {
  const directValue = rawCharacter.version
  if (typeof directValue === 'string' && directValue.trim()) return directValue

  const passiveTree = rawCharacter.passive_tree
  if (passiveTree && typeof passiveTree === 'object' && !Array.isArray(passiveTree)) {
    const nestedValue = (passiveTree as Record<string, unknown>).version
    if (typeof nestedValue === 'string' && nestedValue.trim()) return nestedValue
  }

  const metadata = rawCharacter.metadata
  if (metadata && typeof metadata === 'object' && !Array.isArray(metadata)) {
    const metaValue = (metadata as Record<string, unknown>).version
    if (typeof metaValue === 'string' && metaValue.trim()) return metaValue
  }

  return null
}

function readAlternateAscendancy(rawCharacter: Record<string, unknown>): string | null {
  const passives = rawCharacter.passives
  if (passives && typeof passives === 'object' && !Array.isArray(passives)) {
    const value = (passives as Record<string, unknown>).alternate_ascendancy
    if (typeof value === 'string' && value.trim()) return value
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) return String(value)
  }

  const passiveTree = rawCharacter.passive_tree
  if (passiveTree && typeof passiveTree === 'object' && !Array.isArray(passiveTree)) {
    const nestedPassives = (passiveTree as Record<string, unknown>).passives
    if (nestedPassives && typeof nestedPassives === 'object' && !Array.isArray(nestedPassives)) {
      const value = (nestedPassives as Record<string, unknown>).alternate_ascendancy
      if (typeof value === 'string' && value.trim()) return value
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) return String(value)
    }
  }

  return null
}

function readAtlasHashes(rawLeagueAccount: Record<string, unknown>): number[] {
  const directCandidates = [
    rawLeagueAccount.atlas_passive_hashes,
    rawLeagueAccount.atlasPassiveHashes,
    rawLeagueAccount.atlas_passive_skills,
    rawLeagueAccount.atlasPassiveSkills,
  ]

  for (const candidate of directCandidates) {
    if (Array.isArray(candidate)) {
      return candidate
        .map((value) => (typeof value === 'number' ? value : Number(value)))
        .filter((value) => Number.isFinite(value))
    }
  }

  const atlasPassives = rawLeagueAccount.atlas_passives
  if (atlasPassives && typeof atlasPassives === 'object' && !Array.isArray(atlasPassives)) {
    const hashes = (atlasPassives as Record<string, unknown>).hashes
    if (Array.isArray(hashes)) {
      return hashes
        .map((value) => (typeof value === 'number' ? value : Number(value)))
        .filter((value) => Number.isFinite(value))
    }
  }

  const atlasTrees = rawLeagueAccount.atlas_passive_trees
  if (Array.isArray(atlasTrees)) {
    for (const tree of atlasTrees) {
      if (tree && typeof tree === 'object' && !Array.isArray(tree)) {
        const hashes = (tree as Record<string, unknown>).hashes
        if (Array.isArray(hashes)) {
          return hashes
            .map((value) => (typeof value === 'number' ? value : Number(value)))
            .filter((value) => Number.isFinite(value))
        }
      }
    }
  }

  return []
}

function VisibleItemCard({
  slotLabel,
  item,
  large = false,
  compact = false,
  tiny = false,
  wideCompact = false,
  className = '',
}: {
  slotLabel: string
  item: CharacterProfileItem | null
  large?: boolean
  compact?: boolean
  tiny?: boolean
  wideCompact?: boolean
  className?: string
}) {
  const [itemPreviewOpen, setItemPreviewOpen] = useState(false)
  const { game, rawItems, rawSkills } = useContext(ProfileItems)
  const shellSizeClass = wideCompact
    ? 'w-48 p-2.5'
    : tiny
      ? 'w-[6.25rem] p-2'
      : compact
        ? 'w-24 p-2.5'
        : 'w-full p-3'
  const artSizeClass = large ? 'min-h-44' : tiny ? 'min-h-12' : compact ? 'min-h-14' : 'min-h-28'
  const iconSizeClass = large ? 'h-32 w-32' : tiny ? 'h-7 w-7' : compact ? 'h-8 w-8' : 'h-20 w-20'

  const itemName = item ? profileItemName(item, game) : null
  const shellClassName = `rounded-large bg-content1 min-w-0 max-w-full border text-left ${shellSizeClass} ${className}`
  const content = (
    <>
      {slotLabel && <span className="text-default-500 block text-xs font-medium">{slotLabel}</span>}
      <span
        className={`border-divider bg-content2 mt-2 flex items-center justify-center rounded-medium border ${artSizeClass}`}
      >
        {item ? (
          <PoeItemImage
            src={item.icon}
            className={`${iconSizeClass} max-w-full`}
          />
        ) : (
          <span
            className={`${iconSizeClass} rounded-medium max-w-full border border-dashed border-default-500/30`}
            aria-hidden="true"
          />
        )}
      </span>
      {item ? (
        <>
          <span
            className={`text-foreground block truncate text-center font-medium ${
              tiny ? 'mt-2 text-[11px]' : compact ? 'mt-2 text-xs' : 'mt-3 text-sm'
            }`}
          >
            {itemName}
          </span>
          <span
            className={`text-default-500 block truncate text-center ${
              tiny ? 'mt-0.5 text-[10px]' : compact ? 'mt-0.5 text-[11px]' : 'mt-1 text-xs'
            }`}
          >
            {game === 'poe2' && item.slot === 'Skill' ? 'Skill Gem' : getFrameTypeLabel(item.frameType, item.rarity)}
          </span>
        </>
      ) : (
        <span className="text-default-500 mt-3 block text-center text-xs">Empty</span>
      )}
    </>
  )

  if (!item) return <div className={`${shellClassName} border-divider`}>{content}</div>

  const rawItem = item.id ? rawItems.get(item.id) : game === 'poe2' ? matchIdlessSkill(item, rawSkills) : undefined

  return (
    <Modal>
      <Tooltip delay={0} isOpen={itemPreviewOpen} onOpenChange={setItemPreviewOpen}>
        <Modal.Trigger<'button'>
          render={(props) => <button {...props} type="button" />}
          aria-label={slotLabel ? `${slotLabel}: ${itemName}` : itemName ?? undefined}
          className={`${shellClassName} border-control hover:bg-surface-hover block cursor-pointer transition-colors duration-150`}
          onPointerEnter={(event) => {
            // Pointer entry can precede React Aria's first document pointer move.
            if (event.pointerType !== 'touch') setItemPreviewOpen(true)
          }}
        >
          {content}
        </Modal.Trigger>
        <Tooltip.Content placement="right" offset={8} className="poe-item-tooltip">
          <ItemPopup game={game} item={item} rawItem={rawItem} view="tooltip" />
        </Tooltip.Content>
      </Tooltip>
      <Modal.Backdrop>
        <Modal.Container>
          <Modal.Dialog className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-sm overflow-hidden p-2">
            {({ close }) => (
              <>
                <Modal.Body className="min-h-0 overflow-y-auto">
                  <ItemPopup game={game} item={item} rawItem={rawItem} view="dialog" />
                </Modal.Body>
                <Modal.Footer className="mt-2">
                  <Button variant="outline" className="min-h-11" onPress={close}>Close</Button>
                </Modal.Footer>
              </>
            )}
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  )
}

function EquipmentLayout({
  gear,
  showWeaponSwap,
  game,
}: {
  gear: CharacterProfileItem[]
  showWeaponSwap: boolean
  game: PoeGame | null
}) {
  const gearBySlot = new Map(gear.filter((item) => !!item.slot).map((item) => [item.slot!, item]))
  const additionalGear = gear.filter(({ slot }) =>
    slot && slot !== 'Skill' && !EQUIPMENT_SLOT_ORDER.some((equipmentSlot) => slot === equipmentSlot),
  )
  const PlaceholderCell = () => <div aria-hidden="true" className="hidden @min-[34rem]:block" />

  return (
    <div className="rounded-large border-divider bg-content2 @container border p-4">
      <div className="flex flex-col gap-3">
        <div className="grid gap-3 @min-[34rem]:grid-cols-3 @min-[34rem]:items-end">
          <PlaceholderCell />
          <VisibleItemCard
            slotLabel={getCharacterProfileSlotLabel('Helm')}
            item={gearBySlot.get('Helm') ?? null}
            className="h-full"
          />
          <VisibleItemCard
            slotLabel={getCharacterProfileSlotLabel('Amulet')}
            item={gearBySlot.get('Amulet') ?? null}
            compact
            wideCompact
            className="justify-self-start self-end"
          />
        </div>

        <div className="grid gap-3 @min-[34rem]:grid-cols-3">
          <VisibleItemCard
            slotLabel={
              showWeaponSwap
                ? getCharacterProfileSlotLabel('Weapon2')
                : getCharacterProfileSlotLabel('Weapon')
            }
            item={gearBySlot.get(showWeaponSwap ? 'Weapon2' : 'Weapon') ?? null}
            large
          />
          <VisibleItemCard
            slotLabel={getCharacterProfileSlotLabel('BodyArmour')}
            item={gearBySlot.get('BodyArmour') ?? null}
            large
          />
          <VisibleItemCard
            slotLabel={
              showWeaponSwap
                ? getCharacterProfileSlotLabel('Offhand2')
                : getCharacterProfileSlotLabel('Offhand')
            }
            item={gearBySlot.get(showWeaponSwap ? 'Offhand2' : 'Offhand') ?? null}
            large
          />
        </div>

        <div className="grid gap-3 @min-[34rem]:grid-cols-3">
          <PlaceholderCell />
          <div className="grid w-full grid-cols-2 gap-3">
            <VisibleItemCard
              slotLabel={getCharacterProfileSlotLabel('Ring')}
              item={gearBySlot.get('Ring') ?? null}
              compact
              className="h-full w-full"
            />
            <VisibleItemCard
              slotLabel={getCharacterProfileSlotLabel('Ring2')}
              item={gearBySlot.get('Ring2') ?? null}
              compact
              className="h-full w-full"
            />
          </div>
          <PlaceholderCell />
        </div>

        <div className="grid gap-3 @min-[34rem]:grid-cols-3">
          <VisibleItemCard
            slotLabel={getCharacterProfileSlotLabel('Gloves')}
            item={gearBySlot.get('Gloves') ?? null}
          />
          <VisibleItemCard
            slotLabel={getCharacterProfileSlotLabel('Belt')}
            item={gearBySlot.get('Belt') ?? null}
          />
          <VisibleItemCard
            slotLabel={getCharacterProfileSlotLabel('Boots')}
            item={gearBySlot.get('Boots') ?? null}
          />
        </div>
        {additionalGear.length > 0 && (
          <div className="grid grid-cols-2 gap-3 @min-[34rem]:grid-cols-4">
            {additionalGear.map((item, index) => (
              <VisibleItemCard
                key={item.id ?? `${item.slot}:${index}`}
                slotLabel={game === 'poe2' ? item.slot ?? '' : getCharacterProfileSlotLabel(item.slot)}
                item={item}
                compact
                className="h-full w-full"
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function JewelStrip({ items }: { items: CharacterProfileItem[] }) {
  return (
    <div className="rounded-large border border-divider bg-default-50/60 p-4">
      <SectionTitle title="Jewels" subtitle="Stored passive-tree jewels and related items" />
      {!items.length ? (
        <p className="text-default-400 mt-3 text-sm">No jewels stored yet.</p>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {items.map((item, index) => (
            <VisibleItemCard
              key={`${item.id ?? item.typeLine}-${index}`}
              slotLabel={item.slot ?? 'Jewel'}
              item={item}
              tiny
            />
          ))}
        </div>
      )}
    </div>
  )
}

export function MemberCharacterDetails({
  profile,
  profileGame,
  isLoading,
  isPending = false,
  isMe,
  canSync,
  visibility,
  canToggleVisibility = false,
  visibilityPending = false,
  onToggleVisibility,
  selectionTitle = 'Selected character',
  selectionSubtitle = 'Stored snapshot shown to your group',
}: {
  profile: CharacterProfileSnapshot | null
  profileGame?: PoeGame | null
  isLoading?: boolean
  isPending?: boolean
  isMe: boolean
  canSync: boolean
  visibility?: CharacterProfileVisibility | null
  canToggleVisibility?: boolean
  visibilityPending?: boolean
  onToggleVisibility?: () => void
  selectionTitle?: string
  selectionSubtitle?: string
}) {
  const { game: workspaceGame } = useActiveGroupContext()
  const game = profileGame ?? workspaceGame
  const rawCharacter = profile?.raw_character
  const profileItems = useMemo(
    () => ({ game: game ?? 'poe1', rawItems: indexItems(rawCharacter ?? {}), rawSkills: rawCharacter?.skills }),
    [game, rawCharacter],
  )
  const capabilities = game ? getPoeGameCapabilities(game) : null
  const [showWeaponSwap, setShowWeaponSwap] = useState(false)
  const loading = isLoading || isPending

  if (loading) {
    return (
      <div className="border-t border-divider px-4 py-4">
        <div className="text-default-400 text-sm">Loading character details...</div>
      </div>
    )
  }

  if (!profile) {
    return (
      <div className="border-t border-divider px-4 py-4">
        <div className="rounded-large border border-dashed border-divider bg-default-50/60 p-4">
          <p className="text-foreground text-sm font-medium">No character details synced yet.</p>
          <p className="text-default-400 mt-1 text-sm">
            {isMe && canSync
              ? 'Your details will appear here after the background sync completes.'
              : 'This member has not synced a detailed character snapshot yet.'}
          </p>
        </div>
      </div>
    )
  }

  const ascendancy = getAscendancyLabel(profile.class, profile.ascendancy_class, game ?? 'poe1')
  const equipment = game === 'poe2' ? profile.gear
    : recoverPoe1Equipment(profile.gear, profile.inventory, profileItems.rawItems)
  const skills = game === 'poe2' ? profile.gear.filter(({ slot }) => slot === 'Skill') : []
  const specialisations = profile.passive_tree.specialisations
  const weaponSetAllocationCounts = [specialisations?.set1, specialisations?.set2, specialisations?.set3]
  const alternateAscendancy = readAlternateAscendancy(profile.raw_character)
  const generatedPassiveTreeUrl = buildPassiveTreeUrl({
    game: game ?? 'poe1',
    gameVersion: profile.passive_tree.version ?? readTreeVersion(profile.raw_character),
    classId: profile.passive_tree.classId ?? getCharacterClassId(profile.class),
    ascendancyId: profile.passive_tree.ascendancyId ?? profile.ascendancy_class ?? null,
    alternateAscendancy,
    hashes: profile.passive_tree.hashes,
    hashesEx: profile.passive_tree.hashesEx,
    masteryEffects: profile.passive_tree.masteryEffects,
  })
  const passiveTreeUrl = addPassiveTreeProfileContext(
    generatedPassiveTreeUrl ?? profile.passive_tree.url,
    {
      accountName: profile.poe_account_name,
      characterName: profile.character_name,
    },
  )
  const clusterJewelCount = countPassiveTreeClusterJewels(profile.passive_tree)
  const hasClusterSubgraphs = hasPassiveTreeClusterSubgraphs(profile.passive_tree)
  const hasClusterAwareTreeUrl = hasClusterSubgraphs && !!profile.poe_account_name?.trim()
  const displayVisibility = visibility === 'public' ? 'public' : 'group_only'
  const atlasHashes =
    profile.atlas_tree.hashes.length > 0
      ? profile.atlas_tree.hashes
      : readAtlasHashes(profile.raw_league_account)
  const atlasTreeUrl =
    profile.atlas_tree.url ??
    buildAtlasTreeUrl({
      game: game ?? 'poe1',
      league: profile.atlas_tree.league ?? profile.league,
      hashes: atlasHashes,
    })
  const passiveTreeLinkHint = generatedPassiveTreeUrl
    ? hasClusterAwareTreeUrl
      ? 'Generated from stored tree data with profile context for cluster jewels'
      : hasClusterSubgraphs
        ? 'Generated from stored tree data; standalone link may omit cluster layout'
        : 'Generated from stored tree data'
    : profile.passive_tree.url
      ? 'Direct link from sync'
      : null
  const atlasTreeLinkHint = profile.atlas_tree.url
    ? 'Direct link from sync'
    : atlasTreeUrl
      ? 'Generated from stored tree data'
      : null

  return (
    <div className="border-divider @container border-t px-4 py-4">
      <div className="flex flex-col gap-4">
        {canToggleVisibility ? (
          <div className="rounded-large border border-divider bg-default-50/60 p-4">
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Who can discover this character?
                  </p>
                  <p className="mt-1 text-sm text-default-500">
                    Visibility changes take effect immediately.
                  </p>
                </div>
                <Chip
                  size="sm"
                  variant="soft"
                >
                  {displayVisibility === 'public' ? 'Currently public' : 'Currently group-only'}
                </Chip>
              </div>

              <ToggleButtonGroup
                isDetached
                fullWidth
                selectionMode="single"
                disallowEmptySelection
                isDisabled={visibilityPending}
                selectedKeys={new Set([displayVisibility])}
                onSelectionChange={(keys) => {
                  const [nextVisibility] = Array.from(keys)
                  if (
                    (nextVisibility === 'group_only' || nextVisibility === 'public') &&
                    nextVisibility !== displayVisibility
                  ) {
                    onToggleVisibility?.()
                  }
                }}
                className="grid w-full gap-3 @min-[32rem]:grid-cols-2"
              >
                <ToggleButton
                  id="group_only"
                  aria-label="Set visibility to group only"
                  className="rounded-large border-control data-[selected=true]:border-highlight h-auto min-h-20 w-full justify-start border p-3 text-left [--toggle-button-bg:var(--surface)] [--toggle-button-bg-hover:var(--surface-secondary)]"
                >
                  <span className="flex w-full min-w-0 items-start gap-3">
                    <Users size={18} className="text-default-500 mt-0.5 shrink-0" />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="flex min-w-0 items-center justify-between gap-2">
                        <span className="text-foreground text-sm font-semibold">Group only</span>
                        {displayVisibility === 'group_only' ? (
                          <CheckCircle2 size={16} className="text-highlight shrink-0" aria-hidden="true" />
                        ) : null}
                      </span>
                      <span className="text-default-500 text-xs leading-relaxed">
                        Visible inside this workspace.
                      </span>
                    </span>
                  </span>
                </ToggleButton>
                <ToggleButton
                  id="public"
                  aria-label="Set visibility to public directory"
                  className="rounded-large border-control data-[selected=true]:border-highlight h-auto min-h-20 w-full justify-start border p-3 text-left [--toggle-button-bg:var(--surface)] [--toggle-button-bg-hover:var(--surface-secondary)]"
                >
                  <span className="flex w-full min-w-0 items-start gap-3">
                    <Globe2 size={18} className="text-default-500 mt-0.5 shrink-0" aria-hidden="true" />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="flex min-w-0 items-center justify-between gap-2">
                        <span className="text-foreground text-sm font-semibold">
                          Public directory
                        </span>
                        {displayVisibility === 'public' ? (
                          <CheckCircle2 size={16} className="text-highlight shrink-0" aria-hidden="true" />
                        ) : null}
                      </span>
                      <span className="text-default-500 text-xs leading-relaxed">
                        Discoverable by groups in your league.
                      </span>
                    </span>
                  </span>
                </ToggleButton>
              </ToggleButtonGroup>

              {visibilityPending ? (
                <div className="text-default-500 flex items-center gap-2 text-xs">
                  <Spinner color="current" size="sm" />
                  Updating visibility...
                </div>
              ) : (
                <p className="mt-1 text-sm text-default-500">
                  Public characters can appear in the directory for other groups in your league.
                </p>
              )}
            </div>
          </div>
        ) : null}
        <div className="rounded-large border border-divider bg-default-50/60 p-4">
          <SectionTitle title={selectionTitle} subtitle={selectionSubtitle} />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Chip size="sm" variant="soft" className="max-w-full">
              <span className="min-w-0 wrap-anywhere">{profile.character_name}</span>
            </Chip>
            <Chip size="sm" variant="soft">
              Last synced {formatRelativeTimestamp(profile.last_synced_at)}
            </Chip>
            {profile.class && <Chip size="sm" variant="soft">{profile.class}</Chip>}
            {ascendancy && (
              <Chip size="sm" variant="soft">
                {ascendancy}
              </Chip>
            )}
            {alternateAscendancy && (
              <Chip size="sm" variant="soft">
                Bloodline {alternateAscendancy}
              </Chip>
            )}
            {clusterJewelCount > 0 ? (
              <Chip size="sm" variant="soft">
                {clusterJewelCount} cluster jewel{clusterJewelCount === 1 ? '' : 's'}
              </Chip>
            ) : null}
            {profile.level != null && (
              <Chip size="sm" variant="soft">
                Level {profile.level}
              </Chip>
            )}
          </div>
        </div>

        <div className="grid gap-4 @min-[64rem]:grid-cols-[minmax(0,2.2fr)_minmax(18rem,1fr)]">
          <div className="flex flex-col gap-4">
            <ProfileItems value={profileItems}>
              <div className="rounded-large border border-divider bg-default-50/60 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <SectionTitle
                    title="Equipped gear"
                    subtitle="Select an item to view its details."
                  />
                  <NativeCheckbox
                    id="show-weapon-swap"
                    isSelected={showWeaponSwap}
                    onChange={setShowWeaponSwap}
                  >
                    Show weapon swap
                  </NativeCheckbox>
                </div>
                <div className="mt-3">
                  <EquipmentLayout gear={equipment} showWeaponSwap={showWeaponSwap} game={game} />
                </div>
              </div>

              <JewelStrip items={profile.jewels} />
              {skills.length > 0 && (
                <section className="rounded-large border border-divider bg-default-50/60 p-4">
                  <SectionTitle title="Skills" />
                  <div className="mt-3 grid grid-cols-2 gap-3 @min-[34rem]:grid-cols-4">
                    {skills.map((item, index) => (
                      <VisibleItemCard
                        key={item.id ?? `${item.typeLine}:${index}`}
                        slotLabel=""
                        item={item}
                        compact
                        className="h-full w-full"
                      />
                    ))}
                  </div>
                </section>
              )}
            </ProfileItems>
          </div>

          <div className="flex flex-col gap-4">
            <TreeSection
              title="Passive tree"
              hashCount={profile.passive_tree.hashes.length}
              url={passiveTreeUrl}
              subtitle="Stored from the character detail sync"
              linkHint={passiveTreeLinkHint}
            />
            {game === 'poe2' && weaponSetAllocationCounts.some((nodes) => nodes?.length) && (
              <div className="flex flex-wrap gap-2">
                {weaponSetAllocationCounts.map((nodes, index) => nodes?.length ? (
                  <Chip key={index} size="sm" variant="soft">
                    Weapon set {index + 1} · {nodes.length} {nodes.length === 1 ? 'passive' : 'passives'}
                  </Chip>
                ) : null)}
              </div>
            )}
            {capabilities?.supportsProfileAtlasTree && (profileGame == null || atlasHashes.length > 0 || atlasTreeUrl) && (
              <TreeSection
                title="Atlas tree"
                hashCount={atlasHashes.length}
                url={atlasTreeUrl}
                subtitle="Account atlas snapshot for this league"
                linkHint={atlasTreeLinkHint}
              />
            )}
            {isMe && canSync && (
              <div className="rounded-large border-divider bg-info-soft border p-4">
                <div className="flex items-start gap-2">
                  <Sparkles size={16} className="text-info mt-0.5 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-foreground text-sm font-medium">
                      Detail snapshots refresh in the background
                    </p>
                    <p className="text-default-500 mt-1 text-sm">
                      Your card shows the last successfully stored character profile, not a live
                      read from Path of Exile.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
