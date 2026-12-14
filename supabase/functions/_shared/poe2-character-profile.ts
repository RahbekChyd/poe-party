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
  // GGG also wraps skill names and emphasized text in <style>{content}.
  // Resolve these as text, retaining indexed property placeholders inside.
  return text
    .replace(/<[a-zA-Z][\w-]*>\{((?:[^{}]|\{\d+\})+)\}/g, '$1')
    .replace(/\[([a-zA-Z][^[\]|\r\n]*)(?:\|([^[\]|\r\n]+))?\]/g,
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

export function mapPoe2Properties(properties: unknown) {
  return asArray(properties).filter(isRecord).map(property => {
    const suffix = asText(property.suffix)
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
      ...(suffix && { suffix }),
    }
  }).filter(property => property.name || property.values.length)
}

export function mapPoe2SocketedItems(items: unknown, isSkill = false) {
  return asArray(items).filter(isRecord).map(item => {
    const properties = mapPoe2Properties(item.properties)
    const level = properties.find(p => poe2ItemText(p.name) === 'Level')?.values[0]
    const support = item.support === true
    const requirements = isSkill || support ? mapPoe2Properties(item.requirements) : []
    const supportGemRequirements = isSkill || support ? mapPoe2Properties(item.supportGemRequirements) : []
    return {
      id: asText(item.id),
      name: asText(item.name) ?? '',
      typeLine: asText(item.typeLine) ?? asText(item.baseType) ?? '',
      icon: asText(item.socketedIcon) ?? asText(item.icon),
      support,
      socket: isIndex(item.socket) ? item.socket : undefined,
      level: Number(level?.match(/^\s*(\d+)\b/)?.[1]) || null,
      quality: properties.find(p => poe2ItemText(p.name) === 'Quality')?.values[0] ?? null,
      ...(requirements.length > 0 && { requirements }),
      ...(supportGemRequirements.length > 0 && { supportGemRequirements }),
    }
  })
}

// GGG also lists granted skills as unpositioned, id-less socketed items on
// their host weapon. Require an exact grant match before hiding a copy.
export function isGrantedSkillCopy(
  item: { id?: string | null; socket?: number; support: boolean; typeLine: string },
  grantedSkills: { values: string[] }[],
) {
  if (item.id || item.socket != null || item.support || !item.typeLine) return false
  const name = poe2ItemText(item.typeLine).trim()
  return grantedSkills.some(grant => grant.values.some(value =>
    poe2ItemText(value).trim().replace(/^Level \d+\s+/i, '') === name
  ))
}

export function mapPoe2SkillDetails(raw: unknown) {
  const item = isRecord(raw) ? raw : {}
  const skillDescription = asText(item.secDescrText)
  const skillPages = asArray(item.gemTabs).filter(isRecord).flatMap(tab =>
    asArray(tab.pages).filter(isRecord).flatMap(page => {
      const description = asText(page.description)
      const properties = mapPoe2Properties(page.properties)
      const stats = asArray(page.stats).filter((stat): stat is string => asText(stat) !== null)
      if (!description && !properties.length && !stats.length) return []
      return [{
        name: asText(page.skillName) ?? asText(tab.name) ?? '',
        ...(description && { description }),
        properties,
        stats,
      }]
    })
  )
  return {
    ...(skillDescription && { skillDescription }),
    ...(skillPages.length > 0 && { skillPages }),
  }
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
export function mapPoe2ItemDetails(raw: unknown, isSkill = false) {
  const item = isRecord(raw) ? raw : {}
  const implicit = mapModifiers(item.implicitMods)
  const explicit = mapModifiers(item.explicitMods)
  const grantedSkills = mapPoe2Properties(item.grantedSkills)
  const socketedItems = mapPoe2SocketedItems(item.socketedItems, isSkill)
  return {
    frameTypeId: asText(item.frameTypeId) ?? undefined,
    doubleCorrupted: item.doubleCorrupted === true,
    sanctified: item.sanctified === true,
    desecrated: item.desecrated === true,
    mutated: item.mutated === true,
    sockets: mapPoe2Sockets(item.sockets, item.gemSockets),
    socketedItems: isSkill ? socketedItems : socketedItems.filter(entry => !isGrantedSkillCopy(entry, grantedSkills)),
    properties: mapPoe2Properties(item.properties),
    requirements: mapPoe2Properties(item.requirements),
    weaponRequirements: mapPoe2Properties(item.weaponRequirements),
    supportGemRequirements: mapPoe2Properties(item.supportGemRequirements),
    grantedSkills,
    ...(isSkill && mapPoe2SkillDetails(item)),
    implicitMods: implicit.lines,
    implicitModFlags: implicit.flags,
    explicitMods: explicit.lines,
    explicitModFlags: explicit.flags,
    craftedMods: normalizePoeItemModLines(item.craftedMods),
    fracturedMods: normalizePoeItemModLines(item.fracturedMods),
    desecratedMods: normalizePoeItemModLines(item.desecratedMods),
    enchantMods: normalizePoeItemModLines(item.enchantMods),
    runeMods: normalizePoeItemModLines(item.runeMods),
    bondedMods: normalizePoeItemModLines(item.bondedMods),
    utilityMods: normalizePoeItemModLines(item.utilityMods),
  }
}
