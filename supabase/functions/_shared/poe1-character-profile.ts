import { normalizePoeItemModLines } from './poe-item-mods.ts'
import {
  asArray, asText, isIndex, isRecord, mapPoeModifiers, mapPoeProperties, mapSocketedItem,
} from './poe-profile-fields.ts'

const modifierFlags = ['crafted', 'fractured', 'mutated', 'vestigial', 'rareonly'] as const

// Keep only the Bloodline value needed by tree links. Older Members snapshots
// and the sync function can both use this without sharing provider objects.
export function readPoe1AlternateAscendancy(raw: Record<string, unknown>) {
  const tree = isRecord(raw.passive_tree) ? raw.passive_tree : {}
  for (const passives of [raw.passives, tree.passives]) {
    if (!isRecord(passives)) continue
    const value = passives.alternate_ascendancy
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) return String(value)
  }
  return null
}

const extraSlots = new Set([
  'Ring3', 'BrequelGrafts', 'BrequelGrafts2', 'VisceraHead', 'VisceraBody', 'VisceraArm', 'VisceraLeg',
])

// The provider uses the same inventoryId for every equipped flask or tincture.
export function getPoe1ExtraSlot(slot: string | null | undefined, x?: unknown) {
  if (slot === 'Flask') return isIndex(x) && x < 5 ? `Flask ${x + 1}` : 'Flask'
  return slot && extraSlots.has(slot) ? slot : null
}

const socketColors = new Map([
  ['S', 'R'], ['D', 'G'], ['I', 'B'], ['G', 'W'], ['A', 'A'], ['DV', 'DV'],
])

export function mapPoe1Sockets(sockets: unknown) {
  return asArray(sockets).map((entry, index) => {
    const slot = isRecord(entry) ? entry : {}
    return {
      // Do not infer links between sockets with missing group metadata.
      group: isIndex(slot.group) ? slot.group : -1 - index,
      color: asText(slot.sColour) ?? socketColors.get(asText(slot.attr) ?? '') ?? null,
    }
  })
}

function mapAffixes(item: Record<string, unknown>) {
  const implicit = mapPoeModifiers(item.implicitMods, modifierFlags)
  const explicit = mapPoeModifiers(item.explicitMods, modifierFlags)
  // Keep the original order and per-line flags. The optimizer concatenates
  // explicit, crafted and fractured arrays, so retain only additional legacy
  // entries here. Match duplicates one-for-one, never merge identical rolls.
  function legacyLines(flag: 'crafted' | 'fractured' | 'mutated') {
    const copies = explicit.lines.filter((_, index) => explicit.flags[index][flag])
    return normalizePoeItemModLines(item[flag + 'Mods']).filter(line => {
      const index = copies.indexOf(line)
      if (index < 0) return true
      copies.splice(index, 1)
      return false
    })
  }
  return {
    implicitMods: implicit.lines,
    implicitModFlags: implicit.flags,
    explicitMods: explicit.lines,
    explicitModFlags: explicit.flags,
    craftedMods: legacyLines('crafted'),
    fracturedMods: legacyLines('fractured'),
    mutatedMods: legacyLines('mutated'),
    enchantMods: normalizePoeItemModLines(item.enchantMods),
    utilityMods: normalizePoeItemModLines(item.utilityMods),
    scourgeMods: normalizePoeItemModLines(item.scourgeMods),
    crucibleMods: normalizePoeItemModLines(item.crucibleMods),
  }
}

function abyssEffects(item: Record<string, unknown>) {
  const mods = mapAffixes(item)
  return [
    ...mods.enchantMods, ...mods.utilityMods, ...mods.implicitMods, ...mods.scourgeMods,
    ...mods.fracturedMods, ...mods.explicitMods, ...mods.craftedMods, ...mods.mutatedMods, ...mods.crucibleMods,
  ]
}

export function mapPoe1SocketedItems(rawItems: unknown) {
  return asArray(rawItems).filter(isRecord).map(item => {
    const properties = mapPoeProperties(item.properties, 'poe1')
    const hybrid = isRecord(item.hybrid) ? item.hybrid : {}
    const baseTypeName = asText(hybrid.baseTypeName)
    const colour = asText(item.colour)
    const builtInSupport = asText(item.builtInSupport)
    const abyssJewel = item.abyssJewel === true
    const modifiers = abyssJewel ? abyssEffects(item) : []
    return {
      ...mapSocketedItem(item, properties),
      corrupted: item.corrupted === true,
      abyssJewel,
      ...(colour && /^[SDIG]$/.test(colour) && { colour }),
      ...(builtInSupport && { builtInSupport }),
      ...(baseTypeName && { hybrid: { baseTypeName, isVaalGem: hybrid.isVaalGem === true } }),
      ...(modifiers.length > 0 && { modifiers }),
    }
  })
}

const influenceKeys = ['crusader', 'elder', 'hunter', 'redeemer', 'searing', 'shaper', 'tangled', 'warlord']

export function mapPoe1Influences(raw: unknown) {
  const item = isRecord(raw) ? raw : {}
  const influences = isRecord(item.influences) ? item.influences : {}
  return influenceKeys.filter(key => influences[key] === true || item[key] === true)
}

export function mapPoe1ItemDetails(raw: unknown) {
  const item = isRecord(raw) ? raw : {}
  const notableProperties = mapPoeProperties(item.notableProperties, 'poe1')
  const additionalProperties = mapPoeProperties(item.additionalProperties, 'poe1')
  return {
    frameTypeId: asText(item.frameTypeId) ?? undefined,
    doubleCorrupted: item.doubleCorrupted === true,
    isRelic: item.isRelic === true || isIndex(item.foilVariation),
    mutated: item.mutated === true,
    vestigial: item.vestigial === true,
    mirrored: item.duplicated === true || item.mirrored === true,
    split: item.split === true,
    builtInSupport: asText(item.builtInSupport) ?? undefined,
    influences: mapPoe1Influences(item),
    sockets: mapPoe1Sockets(item.sockets),
    socketedItems: mapPoe1SocketedItems(item.socketedItems),
    properties: mapPoeProperties(item.properties, 'poe1'),
    requirements: mapPoeProperties(item.requirements, 'poe1'),
    ...(notableProperties.length > 0 && { notableProperties }),
    ...(additionalProperties.length > 0 && { additionalProperties }),
    ...mapAffixes(item),
  }
}
