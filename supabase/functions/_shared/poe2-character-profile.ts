import { normalizePoeItemModLines } from './poe-item-mods.ts'

export function getPoe2EquipmentSlot(inventoryId: string | undefined, x: number | undefined) {
  if (typeof x !== 'number' || !Number.isInteger(x) || x < 0) return inventoryId ?? null

  switch (inventoryId) {
    case 'Flask': return x < 2 ? `Flask ${x + 1}` : `Charm ${x - 1}`
    case 'Chakra': return `Chakra ${x + 1}`
    default: return inventoryId ?? null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function asText(value: unknown) {
  return typeof value === 'string' && value.trim() ? value : null
}

// PoE2 keyword links carry a lookup key and an optional player-facing label.
// Keep modifier annotations intact in storage until the popup has classified them.
export function poe2ItemText(text: string): string {
  return text.replace(/\[([a-zA-Z][^[\]|\r\n]*)(?:\|([^[\]|\r\n]+))?\]/g,
    (match, key: string, label?: string) => (label ?? key).trim() || match)
}

function isIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export function mapPoe2Sockets(sockets: unknown, gemSockets: unknown) {
  const slots = asArray(sockets)
  if (!slots.length) {
    return asArray(gemSockets).map(() => ({ group: 0, color: null, type: 'gem' }))
  }
  // Keep the index even if a slot has no metadata. It may still have an occupant.
  return slots.map(entry => {
    const slot = isRecord(entry) ? entry : {}
    return {
      group: isIndex(slot.group) ? slot.group : 0,
      color: null,
      type: asText(slot.type) ?? undefined,
      item: asText(slot.item) ?? undefined,
    }
  })
}

function mapProperties(properties: unknown) {
  return asArray(properties).filter(isRecord).map(property => {
    const values: string[] = []
    const valueColors: number[] = []
    for (const pair of asArray(property.values)) {
      if (!Array.isArray(pair) || typeof pair[0] !== 'string') continue
      values.push(pair[0])
      valueColors.push(isIndex(pair[1]) ? pair[1] : 0)
    }
    return {
      name: asText(property.name) ?? '',
      values,
      valueColors,
      displayMode: isIndex(property.displayMode) ? property.displayMode : undefined,
    }
  }).filter(property => property.name || property.values.length)
}

export function mapPoe2SocketedItems(items: unknown) {
  return asArray(items).filter(isRecord).map(item => {
    const properties = mapProperties(item.properties)
    const level = properties.find(p => poe2ItemText(p.name) === 'Level')?.values[0]
    return {
      id: asText(item.id),
      name: asText(item.name) ?? '',
      typeLine: asText(item.typeLine) ?? asText(item.baseType) ?? '',
      icon: asText(item.socketedIcon) ?? asText(item.icon),
      support: item.support === true,
      socket: isIndex(item.socket) ? item.socket : undefined,
      level: Number(level?.match(/^\s*(\d+)\b/)?.[1]) || null,
      quality: properties.find(p => poe2ItemText(p.name) === 'Quality')?.values[0] ?? null,
    }
  })
}

const modifierFlags = ['crafted', 'fractured', 'mutated', 'desecrated'] as const

function mapModifiers(entries: unknown) {
  const lines: string[] = []
  const flags: Partial<Record<typeof modifierFlags[number], boolean>>[] = []
  for (const entry of asArray(entries)) {
    const source = isRecord(entry) && isRecord(entry.flags) ? entry.flags : {}
    const selected: typeof flags[number] = {}
    for (const key of modifierFlags) {
      if (source[key] === true) selected[key] = true
    }
    // One GGG modifier may render as several lines. Each inherits its flags.
    for (const line of normalizePoeItemModLines([entry])) {
      lines.push(line)
      flags.push(selected)
    }
  }
  return { lines, flags }
}

// Shared by character sync and historical Members snapshots. The public RPC
// removes item IDs and notes, so never copy nested provider objects here.
export function mapPoe2ItemDetails(raw: unknown) {
  const item = isRecord(raw) ? raw : {}
  const implicit = mapModifiers(item.implicitMods)
  const explicit = mapModifiers(item.explicitMods)
  return {
    frameTypeId: asText(item.frameTypeId) ?? undefined,
    sanctified: item.sanctified === true,
    desecrated: item.desecrated === true,
    mutated: item.mutated === true,
    sockets: mapPoe2Sockets(item.sockets, item.gemSockets),
    socketedItems: mapPoe2SocketedItems(item.socketedItems),
    properties: mapProperties(item.properties),
    requirements: mapProperties(item.requirements),
    weaponRequirements: mapProperties(item.weaponRequirements),
    supportGemRequirements: mapProperties(item.supportGemRequirements),
    grantedSkills: mapProperties(item.grantedSkills),
    implicitMods: implicit.lines,
    implicitModFlags: implicit.flags,
    explicitMods: explicit.lines,
    explicitModFlags: explicit.flags,
    craftedMods: normalizePoeItemModLines(item.craftedMods),
    fracturedMods: normalizePoeItemModLines(item.fracturedMods),
    enchantMods: normalizePoeItemModLines(item.enchantMods),
    runeMods: normalizePoeItemModLines(item.runeMods),
    bondedMods: normalizePoeItemModLines(item.bondedMods),
    utilityMods: normalizePoeItemModLines(item.utilityMods),
  }
}
