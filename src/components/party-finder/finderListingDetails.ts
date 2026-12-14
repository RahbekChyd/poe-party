import type { FinderListing } from './usePartyFinder'
import type { PoeGame } from '../../lib/poe-game'

interface FinderPlayTime {
  days: number[]
  start: string
  end: string
}

export interface FinderListingDetails {
  roles: string[]
  // The publish RPC requires these fields even though Finder hides schedules.
  play_times: FinderPlayTime[]
  time_zone: string
  region: string
  languages: string[]
  other: string
}

export const finderRoles = [
  { id: 'carry', label: 'Carry', aliases: ['dps', 'damage dealer'] },
  { id: 'culler', label: 'Culler', aliases: ['magic find', 'mf', 'mf culler'] },
  { id: 'aurabot', label: 'Aurabot', aliases: ['aura support', 'aura bot'] },
  { id: 'cursebot', label: 'Cursebot', aliases: ['curse support', 'curse bot', 'hex support'] },
  { id: 'mana_guardian', label: 'Mana Guardian', aliases: ['manabot', 'mana support'] },
  { id: 'crybot', label: 'Crybot', aliases: ['warcry', 'warcry support'] },
  { id: 'banner_fortify', label: 'Banner / Fortify', aliases: ['banner', 'fortify', 'banner support', 'bannerbot'] },
  { id: 'resetter', label: '5-way resetter', aliases: ['resetter', 'reset', '5 way resetter'] },
  { id: 'map_prep', label: 'Map prep / Atlas', aliases: ['map prep', 'map preparation', 'atlas', 'map roller'] },
  { id: 'trader', label: 'Trader', aliases: ['seller', 'trade'] },
  { id: 'flexible', label: 'Flexible', aliases: ['any role', 'any', 'flex'] },
]

export const retiredFinderRoles = [
  { id: 'mapper', label: 'Map clear', aliases: ['mapper', 'clear', 'clear speed'] },
  { id: 'bosser', label: 'Boss DPS', aliases: ['bosser', 'boss carry', 'boss damage'] },
  { id: 'link_support', label: 'Link support', aliases: ['link', 'linkbot'] },
  { id: 'debuff_support', label: 'Debuff support', aliases: ['shockbot', 'wither', 'shock', 'exposure'] },
  { id: 'mine_support', label: 'Mine support', aliases: ['minebot', 'miner'] },
]

export const finderRegions = [
  { id: 'north_america', label: 'North America' },
  { id: 'south_america', label: 'South America' },
  { id: 'europe', label: 'Europe' },
  { id: 'asia', label: 'Asia' },
  { id: 'oceania', label: 'Oceania' },
  { id: 'africa', label: 'Africa' },
  { id: 'flexible', label: 'Flexible' },
]

export const finderLanguages = [
  { id: 'en', label: 'English' },
  { id: 'de', label: 'German' },
  { id: 'fr', label: 'French' },
  { id: 'es', label: 'Spanish' },
  { id: 'pt', label: 'Portuguese' },
  { id: 'ru', label: 'Russian' },
  { id: 'pl', label: 'Polish' },
  { id: 'uk', label: 'Ukrainian' },
  { id: 'it', label: 'Italian' },
  { id: 'zh', label: 'Chinese' },
  { id: 'ja', label: 'Japanese' },
  { id: 'ko', label: 'Korean' },
  { id: 'th', label: 'Thai' },
  { id: 'vi', label: 'Vietnamese' },
  { id: 'tr', label: 'Turkish' },
  { id: 'other', label: 'Other language' },
]

export const listingRoles = [...finderRoles, ...retiredFinderRoles]

const poe2RoleIds = new Set(['carry', 'mapper', 'bosser', 'debuff_support', 'trader', 'flexible'])
export const poe2FinderRoles = listingRoles.filter(({ id }) => poe2RoleIds.has(id))

export function finderRoleOptions(game: PoeGame, includeRetired = false) {
  if (game === 'poe2') return poe2FinderRoles
  return includeRetired ? listingRoles : finderRoles
}

const legacyRegionNames = new Map(Object.entries({
  na: 'north_america',
  'us east': 'north_america',
  'us west': 'north_america',
  washington: 'north_america',
  'washington d.c.': 'north_america',
  texas: 'north_america',
  california: 'north_america',
  canada: 'north_america',
  'são paulo': 'south_america',
  'sao paulo': 'south_america',
  brazil: 'south_america',
  sa: 'south_america',
  eu: 'europe',
  'european union': 'europe',
  amsterdam: 'europe',
  frankfurt: 'europe',
  london: 'europe',
  paris: 'europe',
  milan: 'europe',
  moscow: 'europe',
  singapore: 'asia',
  japan: 'asia',
  tokyo: 'asia',
  korea: 'asia',
  'hong kong': 'asia',
  australia: 'oceania',
  sydney: 'oceania',
  au: 'oceania',
  'south africa': 'africa',
  'cape town': 'africa',
  any: 'flexible',
}))

function optionLabels(ids: string[], options: { id: string; label: string }[]) {
  return ids.map(id => options.find(option => option.id === id)?.label ?? id).join(', ')
}

export function formatFinderRoles(roles: string[]) {
  return optionLabels(roles, listingRoles)
}

export function finderListingFacts(listing: FinderListing) {
  const { details } = listing
  return details
    ? [
      { label: 'Open roles', value: formatFinderRoles(details.roles) },
      { label: 'Region', value: optionLabels([details.region], finderRegions) },
      { label: 'Language', value: optionLabels(details.languages, finderLanguages) },
      ...(details.other ? [{ label: 'Other', value: details.other }] : []),
    ]
    : [
      { label: 'Open roles', value: listing.roles },
      { label: 'Farming activity and tier', value: listing.activity },
      { label: 'Gateway', value: listing.gateway },
      { label: 'Language', value: listing.language },
      { label: 'Loot split', value: listing.loot_split },
    ].filter(({ value }) => !!value)
}

export function initialFinderListingDetails(listing: FinderListing | null): FinderListingDetails {
  if (listing?.details) return listing.details

  const draft: FinderListingDetails = {
    roles: [],
    play_times: [],
    time_zone: 'UTC',
    region: '',
    languages: [],
    other: '',
  }
  if (!listing) return draft

  function migrateChoices(
    value: string,
    options: { id: string; label: string; aliases?: string[] }[],
    limit: number,
  ) {
    const ids = new Set<string>()
    const remaining = []
    for (const part of value.split(/[,/;&]|\band\b/i).map(text => text.trim()).filter(Boolean)) {
      const option = options.find(({ id, label, aliases = [] }) =>
        [id, label, ...aliases].some(name => name.toLowerCase() === part.toLowerCase()),
      )
      if (option && (ids.has(option.id) || ids.size < limit)) ids.add(option.id)
      else remaining.push(part)
    }
    return { ids: [...ids], remaining }
  }

  const roles = migrateChoices(listing.roles, listingRoles, 8)
  const languages = migrateChoices(listing.language, finderLanguages, 6)
  const gateway = listing.gateway.trim().toLowerCase()
  const matchedRegion = finderRegions.find(({ id, label }) => id === gateway || label.toLowerCase() === gateway)
  const region = matchedRegion?.id ?? legacyRegionNames.get(gateway) ?? ''
  return {
    ...draft,
    roles: roles.ids,
    region,
    languages: languages.ids,
    other: [
      listing.activity && `Farming: ${listing.activity}`,
      listing.loot_split && `Loot: ${listing.loot_split}`,
      roles.remaining.length > 0 && `Open roles: ${roles.remaining.join(', ')}`,
      !matchedRegion && listing.gateway && `Gateway: ${listing.gateway}`,
      languages.remaining.length > 0 && `Language: ${languages.remaining.join(', ')}`,
    ].filter(Boolean).join('\n'),
  }
}
