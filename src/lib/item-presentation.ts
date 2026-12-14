import {
  isGrantedSkillCopy, mapPoe2Properties, mapPoe2SkillDetails, mapPoe2SocketedItems, mapPoe2Sockets, poe2ItemText,
} from '../../supabase/functions/_shared/poe2-character-profile'
import {
  getFrameTypeLabel, getItemDisplayName, type CharacterProfileItem, type CharacterProfileProperty,
  type CharacterProfileSocketedItem,
} from './character-profile'
import { asRecord, readString, readStringList } from './parse-helpers'
import type { PoeGame } from './poe-game'

const valueColors = ['default', 'augmented', 'unmet', 'physical', 'fire', 'cold', 'lightning', 'chaos'] as const
const rarities = ['normal', 'magic', 'rare', 'unique', 'relic', 'gem', 'currency'] as const
const sharedKinds = ['enchant', 'implicit', 'fractured', 'explicit', 'crafted', 'veiled', 'mutated', 'scourge', 'crucible'] as const
const poe2Kinds = [...sharedKinds, 'rune', 'bonded', 'utility', 'desecrated'] as const
type ModKind = typeof poe2Kinds[number] | 'combined' | 'unclassified'

export type ItemTextPart = { text: string; color: typeof valueColors[number] | 'label' | 'gem' }
export type ItemModLine = { text: string; kind: ModKind | 'sanctified' | 'corrupted' | 'synthesised' | 'info' }
export type ItemPresentation = {
  title: string
  baseLine: string | null
  rarity: typeof rarities[number]
  properties: ItemTextPart[][]
  requirements: ItemTextPart[]
  weaponRequirements: ItemTextPart[][]
  supportGemRequirements: ItemTextPart[][]
  grantedSkills: ItemTextPart[][]
  skillDescription: string | null
  skillPages: { name: string; description?: string; properties: ItemTextPart[][]; stats: string[] }[]
  sockets: { position: number | null; item: CharacterProfileSocketedItem | null; requirements?: ItemTextPart[][] }[]
  sections: ItemModLine[][]
  statuses: ItemModLine[]
}

// Keep the index local to the selected snapshot.
export function indexItems(character: Record<string, unknown>) {
  const index = new Map<string, unknown>()
  for (const list of [character.items, character.equipment, character.jewels, character.skills]) {
    if (!Array.isArray(list)) continue
    for (const item of list) {
      const id = readString(asRecord(item).id)
      if (id && !index.has(id)) index.set(id, item)
    }
  }
  return index
}

// Granted skills can have no ID. Older syncs saved only five properties and
// sorted supports. Compare that same information without reordering the UI.
export function matchIdlessSkill(item: CharacterProfileItem, skills: unknown) {
  if (item.id || item.slot !== 'Skill' || !item.typeLine || !item.icon ||
    !Array.isArray(item.properties) || !item.properties.length || !Array.isArray(skills)) return
  function signature(properties: CharacterProfileProperty[], supports: unknown) {
    const fields = properties.slice(0, 5).map(p => [p?.name, p?.values])
    const names = Array.isArray(supports) ? supports.map(s => readString(asRecord(s).typeLine)).sort() : []
    return JSON.stringify([fields, names])
  }
  const saved = signature(item.properties, item.socketedItems)
  const matches = skills.filter(entry => {
    const raw = asRecord(entry)
    return !raw.id && raw.typeLine === item.typeLine && raw.icon === item.icon &&
      signature(mapPoe2Properties(raw.properties), raw.socketedItems) === saved
  })
  return matches.length === 1 ? matches[0] : undefined
}

function label(text: string): ItemTextPart {
  return { text, color: 'label' }
}

function joinParts(groups: ItemTextPart[][], separator = ', '): ItemTextPart[] {
  return groups.flatMap((group, i) => i ? [label(separator), ...group] : group)
}

export function profileItemName(item: CharacterProfileItem, game: PoeGame) {
  const name = getItemDisplayName(item)
  return game === 'poe2' ? poe2ItemText(name) : name
}

function fields(raw: unknown, saved: CharacterProfileProperty[] | undefined, poe2: boolean, requirement = false) {
  const entries = Array.isArray(raw) && raw.length ? raw : Array.isArray(saved) ? saved : []
  return entries.flatMap((entry): ItemTextPart[][] => {
    const field = asRecord(entry)
    let name = readString(field.name)?.trim() ?? ''
    if (poe2) name = poe2ItemText(name)
    if (requirement) name = name.replace(/^requires\s+/i, '')
    const values: ItemTextPart[] = []
    const colors = Array.isArray(field.valueColors) ? field.valueColors : []
    const rawValues = Array.isArray(field.values) ? field.values : []
    for (const [index, value] of rawValues.entries()) {
      const [text, code] = Array.isArray(value) ? value : [value, colors[index]]
      if (typeof text === 'string' && text) {
        values.push({
          text: poe2 ? poe2ItemText(text) : text,
          color: poe2 && code === 25 ? 'gem' : typeof code === 'number' ? valueColors[code] ?? 'default' : 'default',
        })
      }
    }
    if (!values.length) return name && (poe2 || !requirement) ? [[label(name)]] : []
    const parts = joinParts(values.map(value => [value]))
    const suffix = poe2 && readString(field.suffix)?.trim()
    const row = (line: ItemTextPart[]) => [suffix ? [...line, label(' ' + poe2ItemText(suffix))] : line]
    if (!name) return row(parts)
    // Indexed property templates can survive even when a snapshot lost displayMode.
    if (/\{\d+\}|%\d+/.test(name)) {
      return row(name.split(/(\{\d+\}|%\d+)/).filter(Boolean).map(piece => {
        const index = piece.match(/^(?:\{(\d+)\}|%(\d+))$/)
        return index ? values[Number(index[1] ?? index[2])] ?? label(piece) : label(piece)
      }))
    }
    // Let requirements wrap at commas without orphaning an attribute or its value.
    if (field.displayMode === 1 || (requirement && /^(str|dex|int)$/i.test(name))) {
      return row([...parts, label((requirement ? '\u00a0' : ' ') + name)])
    }
    const separator = requirement ? '\u00a0' : name.endsWith(':') ? ' ' : ': '
    return row([label(name + separator), ...parts])
  })
}

function supportRequirements(gem: CharacterProfileSocketedItem): ItemTextPart[][] {
  const rows = [
    ...fields(undefined, gem.requirements, true, true),
    ...fields(undefined, gem.supportGemRequirements, true, true),
  ]
  return rows.length ? [[label('Requires '), ...joinParts(rows)]] : []
}

function socketRows(item: CharacterProfileItem, raw: Record<string, unknown>): ItemPresentation['sockets'] {
  const skill = item.slot === 'Skill'
  const capacity = mapPoe2Sockets(raw.sockets, raw.gemSockets).length || item.sockets?.length || 0
  const recovered = mapPoe2SocketedItems(raw.socketedItems, skill)
  const grants = mapPoe2Properties(raw.grantedSkills)
  const grantedSkills = grants.length ? grants : item.grantedSkills ?? []
  const occupants = recovered.length ? recovered : item.socketedItems ?? []
  const placed = new Map<number, CharacterProfileSocketedItem>()
  const unknown: CharacterProfileSocketedItem[] = []
  for (const saved of occupants) {
    if (!skill && isGrantedSkillCopy(saved, grantedSkills)) continue
    const occupant = {
      ...saved,
      name: poe2ItemText(saved.name ?? ''),
      typeLine: poe2ItemText(saved.typeLine ?? ''),
      quality: saved.quality ? poe2ItemText(saved.quality) : null,
    }
    const position = occupant.socket
    if (position != null && Number.isSafeInteger(position) && position >= 0 &&
      (!capacity || position < capacity) && !placed.has(position)) {
      placed.set(position, occupant)
    } else {
      unknown.push(occupant)
    }
  }
  // Without every position we know how many sockets are empty, but not which ones.
  const rows: ItemPresentation['sockets'] = capacity && !unknown.length
    ? Array.from({ length: capacity }, (_, position) => ({ position, item: placed.get(position) ?? null }))
    : [...placed].sort(([a], [b]) => a - b).map(([position, item]) => ({ position, item }))
  for (const occupant of unknown) rows.push({ position: null, item: occupant })
  while (rows.length < capacity) rows.push({ position: null, item: null })
  if (skill) {
    for (const row of rows) if (row.item) row.requirements = supportRequirements(row.item)
  }
  return rows
}

// Classify modifier annotations before rendering keyword labels. A link such as
// [Mark|Mark] at the start of a line is part of the description.
const leadingMarker = /^(?:\[([^\]]+)\]|\{([^}]+)\})/
const trailingMarker = /(?:\[([^\]]+)\]|\(([^)]+)\))$/
const bondedPrefix = /^(?:\[(?:ShamanOnlyMods\|)?Bonded\]|Bonded)\s*:\s*/i

function parseLine(text: string, fallback: ModKind, poe2: boolean, flagged?: ModKind) {
  let marker: ModKind | undefined
  let corrupted = false
  let sanctified = false
  for (const pattern of [leadingMarker, trailingMarker]) {
    while (text) {
      // Some runeMods contain conditional Bonded effects alongside the rune itself.
      if (poe2 && pattern === leadingMarker && bondedPrefix.test(text)) {
        marker = 'bonded'
        text = text.replace(bondedPrefix, '')
        continue
      }
      const match = text.match(pattern)
      if (!match) break
      // A linked word can be part of a compound or a condition, e.g.
      // "[Rune]-only sockets" or "while [Corrupted]".
      if (poe2 && match[1] && (pattern === leadingMarker
        ? /^\S/.test(text.slice(match[0].length))
        : /\b(?:while|when|if|is|are|per|each|a|an)\s+$/i.test(text.slice(0, match.index)))) break
      const token = (match[1] ?? match[2]).trim().toLowerCase()
      const kinds = poe2 ? poe2Kinds : sharedKinds
      const kind = kinds.find(k => k === token) ?? (token === 'enchanted' ? 'enchant' : undefined)
      if (token === 'corrupted') corrupted = true
      else if (poe2 && token === 'sanctified') sanctified = true
      else if (!kind) break
      marker ??= kind
      text = text.replace(pattern, '').trim()
    }
  }
  if (/^corrupted$/i.test(text)) return { text: '', corrupted: true, sanctified, kind: fallback }
  if (poe2 && /^sanctified$/i.test(text)) return { text: '', corrupted, sanctified: true, kind: fallback }
  const kind = flagged ?? marker ?? fallback
  if (kind === 'veiled' && text) {
    if (/^prefix/i.test(text)) text = 'Veiled Prefix'
    else if (/^suffix/i.test(text)) text = 'Veiled Suffix'
    else if (!/^veiled\b/i.test(text)) text = 'Veiled Modifier'
  }
  return { text: poe2 ? poe2ItemText(text) : text, kind, corrupted, sanctified }
}

function modifiers(item: CharacterProfileItem, raw: Record<string, unknown>, poe2: boolean) {
  function modLines(entries: unknown, fallback: ModKind, savedFlags?: unknown[]) {
    if (!Array.isArray(entries)) return []
    return entries.flatMap((entry, index) => {
      const record = asRecord(entry)
      const flags = asRecord(record.flags ?? savedFlags?.[index])
      const flagged = (poe2 ? poe2Kinds : sharedKinds).find(k => flags[k] === true)
      const description = readString(entry) ?? readString(record.description) ?? ''
      return description.split(/\r?\n/).map(line => parseLine(line.trim(), fallback, poe2, flagged))
        .filter(line => line.text || line.corrupted || line.sanctified)
    })
  }
  const source = (entries: unknown, saved: string[] | undefined, kind: ModKind, flags?: unknown[]) => {
    const parsed = modLines(entries, kind)
    return parsed.length ? parsed : modLines(saved, kind, flags)
  }
  const explicit = source(raw.explicitMods, item.explicitMods, 'explicit', item.explicitModFlags)
  // An annotated line can also appear in its own modifier array. Match copies
  // one-for-one so two identical effects in a single source still show twice.
  function separateMods(kind: 'crafted' | 'fractured' | 'bonded' | 'desecrated', original: typeof explicit) {
    const copies = original.filter(line => line.kind === kind).map(line => line.text)
    const key = `${kind}Mods` as const
    return source(raw[key], item[key], kind).filter(line => {
      const index = copies.indexOf(line.text)
      if (index < 0) return true
      copies.splice(index, 1)
      return false
    })
  }
  // Older snapshots folded rune and bonded effects into enchantMods. If we can
  // recover the originals, never also render that combined list.
  const combined = poe2 && !item.runeMods && !item.bondedMods
  const runes = poe2 ? source(raw.runeMods, item.runeMods, 'rune') : []
  const bonded = poe2 ? separateMods('bonded', runes) : []
  const enchants = modLines(raw.enchantMods, 'enchant')
  const implicit = source(raw.implicitMods, item.implicitMods, 'implicit', item.implicitModFlags)
  const useSaved = !enchants.length && !(combined && (runes.length || bonded.length))
  const lines = [
    ...(useSaved ? modLines(item.enchantMods, combined ? 'combined' : 'enchant') : enchants),
    ...runes,
    ...bonded,
    ...(poe2 ? source(raw.utilityMods, item.utilityMods, 'utility') : []),
    ...implicit,
    ...modLines(raw.scourgeMods, 'scourge'),
    ...separateMods('fractured', explicit),
    ...explicit,
    ...separateMods('crafted', explicit),
    ...(poe2 ? separateMods('desecrated', [...implicit, ...explicit]) : []),
    ...source(raw.veiledMods, item.veiledMods, 'veiled'),
    ...modLines(raw.crucibleMods, 'crucible'),
  ]
  if (!lines.length) lines.push(...modLines(item.modifiers, poe2 ? 'unclassified' : 'explicit'))
  const groups: Record<string, ItemModLine[]> = {
    enchant: [], combined: [], rune: [], bonded: [], utility: [], implicit: [],
    scourge: [], explicit: [], desecrated: [], crucible: [],
  }
  for (const { text, kind } of lines) {
    if (text) (groups[kind] ?? groups.explicit).push({ text, kind })
  }

  const statuses: ItemModLine[] = []
  if (item.itemLevel != null && (!poe2 || item.itemLevel > 0)) {
    statuses.push({ kind: 'info', text: 'Item Level: ' + item.itemLevel })
  }
  if (item.influences?.length) statuses.push({ kind: 'info', text: item.influences.join(' · ') })
  if (item.synthesised) statuses.push({ kind: 'synthesised', text: 'Synthesised Item' })
  if (item.fractured) statuses.push({ kind: 'fractured', text: 'Fractured Item' })
  if (item.veiled && !lines.some(m => m.kind === 'veiled')) statuses.push({ kind: 'veiled', text: 'Veiled Item' })
  if (poe2 && (item.mutated || raw.mutated === true) && !groups.explicit.some(m => m.kind === 'mutated')) {
    statuses.push({ kind: 'mutated', text: 'Mutated' })
  }
  if (poe2 && (item.desecrated || raw.desecrated === true) && !groups.desecrated.length) {
    statuses.push({ kind: 'desecrated', text: 'Desecrated' })
  }
  if (poe2 && (item.sanctified || raw.sanctified === true || lines.some(m => m.sanctified))) {
    statuses.push({ kind: 'sanctified', text: 'Sanctified' })
  }
  if (poe2 && (item.doubleCorrupted || raw.doubleCorrupted === true)) {
    statuses.push({ kind: 'corrupted', text: 'Double Corrupted' })
  } else if (item.corrupted || raw.corrupted || lines.some(m => m.corrupted)) {
    statuses.push({ kind: 'corrupted', text: 'Corrupted' })
  }
  return { sections: Object.values(groups).filter(group => group.length), statuses }
}

export function buildItemPresentation(
  item: CharacterProfileItem, rawItem?: unknown, game: PoeGame = 'poe1',
): ItemPresentation {
  const raw = asRecord(rawItem)
  const poe2 = game === 'poe2'
  const title = profileItemName(item, game)
  const base = item.typeLine.trim() || item.baseType?.trim() || ''
  const type = poe2 ? poe2ItemText(base) : base
  const frame = item.rarity || readString(raw.frameTypeId) || item.frameTypeId || getFrameTypeLabel(item.frameType, null)
  const requirements = fields(raw.requirements, item.requirements, poe2, true)
  const skill = poe2 && item.slot === 'Skill'
  const recovered = skill ? mapPoe2SkillDetails(raw) : {}
  const description = skill && (recovered.skillDescription ?? readString(item.skillDescription))
  const pages = skill ? recovered.skillPages ?? item.skillPages ?? [] : []
  function extraFields(key: 'weaponRequirements' | 'supportGemRequirements' | 'grantedSkills', prefix: string, hasLabel: RegExp) {
    if (!poe2) return []
    return fields(raw[key], item[key], poe2).map(parts => {
      // Keep a granted skill's level together on narrow screens.
      for (const part of parts) part.text = part.text.replace(/\bLevel (?=\d)/g, 'Level\u00a0')
      return hasLabel.test(parts[0].text) ? parts : [label(prefix), ...parts]
    })
  }
  const weapons = extraFields('weaponRequirements', 'Requires ', /^(?:requires|weapons?)\b/i)
  // Each weapon entry is an alternative, not a simultaneous requirement.
  const alternatives = weapons.length > 1 && weapons.every(parts => parts[0].text === 'Requires ')
  return {
    title,
    baseLine: type && type !== title ? type : null,
    rarity: skill ? 'gem' : rarities.find(r => r === frame.toLowerCase()) ?? 'normal',
    properties: fields(raw.properties, item.properties, poe2),
    requirements: requirements.length ? [label('Requires '), ...joinParts(requirements)] : [],
    weaponRequirements: alternatives
      ? [[label('Requires '), ...joinParts(weapons.map(parts => parts.slice(1)), ' or ')]]
      : weapons,
    supportGemRequirements: extraFields('supportGemRequirements', 'Support requirements: ', /^support\b/i),
    grantedSkills: extraFields('grantedSkills', 'Grants ', /^grants?\b/i),
    skillDescription: description ? poe2ItemText(description) : null,
    skillPages: (Array.isArray(pages) ? pages : []).flatMap(page => {
      const description = readString(page?.description)
      const properties = fields(undefined, page?.properties, true)
      const stats = readStringList(page?.stats).map(poe2ItemText)
      if (!description && !properties.length && !stats.length) return []
      return [{
        name: poe2ItemText(readString(page?.name) ?? ''),
        description: description ? poe2ItemText(description) : undefined,
        properties, stats,
      }]
    }),
    sockets: poe2 ? socketRows(item, raw) : [],
    ...modifiers(item, raw, poe2),
  }
}
