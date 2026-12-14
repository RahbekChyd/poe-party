import { getFrameTypeLabel, getItemDisplayName, type CharacterProfileItem, type CharacterProfileProperty } from './character-profile'
import { asRecord, readString } from './parse-helpers'

const valueColors = ['default', 'augmented', 'unmet', 'physical', 'fire', 'cold', 'lightning', 'chaos'] as const
const rarities = ['normal', 'magic', 'rare', 'unique', 'relic', 'gem', 'currency'] as const
const modKinds = ['enchant', 'implicit', 'fractured', 'explicit', 'crafted', 'veiled', 'mutated', 'scourge', 'crucible'] as const
type ModKind = typeof modKinds[number]

export type Poe1TextPart = { text: string; color: typeof valueColors[number] | 'label' }
export type Poe1ModLine = { text: string; kind: ModKind | 'corrupted' | 'synthesised' | 'info' }
export type Poe1ItemPresentation = {
  title: string
  baseLine: string | null
  rarity: typeof rarities[number]
  properties: Poe1TextPart[][]
  requirements: Poe1TextPart[]
  sections: Poe1ModLine[][]
  statuses: Poe1ModLine[]
}

// Keep the index local to the selected snapshot. Only the displayed item's ID can
// supply styling metadata, never another item with a similar name or slot.
export function indexPoe1Items(character: Record<string, unknown>) {
  const index = new Map<string, unknown>()
  for (const list of [character.items, character.equipment, character.jewels]) {
    if (!Array.isArray(list)) continue
    for (const item of list) {
      const id = readString(asRecord(item).id)
      if (id && !index.has(id)) index.set(id, item)
    }
  }
  return index
}

function label(text: string): Poe1TextPart {
  return { text, color: 'label' }
}

function joinParts(groups: Poe1TextPart[][]): Poe1TextPart[] {
  return groups.flatMap((group, i) => i ? [label(', '), ...group] : group)
}

function fields(raw: unknown, saved: CharacterProfileProperty[], requirement = false) {
  const entries = Array.isArray(raw) && raw.length ? raw : saved ?? []
  return entries.flatMap((entry): Poe1TextPart[][] => {
    const field = asRecord(entry)
    let name = readString(field.name)?.trim() ?? ''
    if (requirement) name = name.replace(/^requires\s+/i, '')
    const values: Poe1TextPart[] = []
    for (const value of Array.isArray(field.values) ? field.values : []) {
      const [text, code] = Array.isArray(value) ? value : [value, 0]
      if (typeof text === 'string' && text) {
        values.push({ text, color: typeof code === 'number' ? valueColors[code] ?? 'default' : 'default' })
      }
    }
    if (!values.length) return name && !requirement ? [[label(name)]] : []
    const parts = joinParts(values.map(value => [value]))
    if (!name) return [parts]
    // Indexed property templates can survive even when a snapshot lost displayMode.
    if (/\{\d+\}|%\d+/.test(name)) {
      return [name.split(/(\{\d+\}|%\d+)/).filter(Boolean).map(piece => {
        const index = piece.match(/^(?:\{(\d+)\}|%(\d+))$/)
        return index ? values[Number(index[1] ?? index[2])] ?? label(piece) : label(piece)
      })]
    }
    // Let requirements wrap at commas without orphaning an attribute or its value.
    if (field.displayMode === 1 || (requirement && /^(str|dex|int)$/i.test(name))) {
      return [[...parts, label((requirement ? '\u00a0' : ' ') + name)]]
    }
    return [[label(name + (requirement ? '\u00a0' : ': ')), ...parts]]
  })
}

// Only consume known, standalone annotations at the edges of a mod. Keywords
// inside a description and unknown bracketed expressions are player-facing text.
const leadingMarker = /^(?:\[([^\]]+)\]|\{([^}]+)\})/
const trailingMarker = /(?:\[([^\]]+)\]|\(([^)]+)\))$/

function parseLine(text: string, fallback: ModKind, flagged?: ModKind) {
  let marker: ModKind | undefined
  let corrupted = false
  for (const pattern of [leadingMarker, trailingMarker]) {
    while (text) {
      const match = text.match(pattern)
      if (!match) break
      const token = (match[1] ?? match[2]).trim().toLowerCase()
      const kind = modKinds.find(k => k === token) ?? (token === 'enchanted' ? 'enchant' : undefined)
      if (token === 'corrupted') corrupted = true
      else if (!kind) break
      marker ??= kind
      text = text.replace(pattern, '').trim()
    }
  }
  if (/^corrupted$/i.test(text)) return { text: '', corrupted: true, kind: fallback }
  const kind = flagged ?? marker ?? fallback
  if (kind === 'veiled' && text) {
    if (/^prefix/i.test(text)) text = 'Veiled Prefix'
    else if (/^suffix/i.test(text)) text = 'Veiled Suffix'
    else if (!/^veiled\b/i.test(text)) text = 'Veiled Modifier'
  }
  return { text, kind, corrupted }
}

function modLines(entries: unknown, fallback: ModKind) {
  if (!Array.isArray(entries)) return []
  return entries.flatMap(entry => {
    const record = asRecord(entry)
    const flags = asRecord(record.flags)
    const flagged = modKinds.find(k => flags[k] === true)
    const description = readString(entry) ?? readString(record.description) ?? ''
    return description.split(/\r?\n/).map(line => parseLine(line.trim(), fallback, flagged))
      .filter(line => line.text || line.corrupted)
  })
}

function modifiers(item: CharacterProfileItem, raw: Record<string, unknown>) {
  const source = (entries: unknown, saved: string[], kind: ModKind) => {
    const parsed = modLines(entries, kind)
    return parsed.length ? parsed : modLines(saved, kind)
  }
  const explicit = source(raw.explicitMods, item.explicitMods, 'explicit')
  // Sync splits flagged affixes out of explicitMods. Restore source order when
  // available and avoid showing the split copies as additional modifiers.
  function separateAffixes(kind: 'crafted' | 'fractured', saved: string[]) {
    const copies = explicit.filter(line => line.kind === kind).map(line => line.text)
    return source(raw[kind + 'Mods'], saved, kind).filter(line => {
      const index = copies.indexOf(line.text)
      if (index < 0) return true
      copies.splice(index, 1)
      return false
    })
  }
  const lines = [
    ...source(raw.enchantMods, item.enchantMods, 'enchant'),
    ...source(raw.implicitMods, item.implicitMods, 'implicit'),
    ...modLines(raw.scourgeMods, 'scourge'),
    ...separateAffixes('fractured', item.fracturedMods),
    ...explicit,
    ...separateAffixes('crafted', item.craftedMods),
    ...source(raw.veiledMods, item.veiledMods, 'veiled'),
    ...modLines(raw.crucibleMods, 'crucible'),
  ]
  if (!lines.length) lines.push(...modLines(item.modifiers, 'explicit'))
  const groups: Record<string, Poe1ModLine[]> = { enchant: [], implicit: [], scourge: [], explicit: [], crucible: [] }
  for (const { text, kind } of lines) {
    if (text) (groups[kind] ?? groups.explicit).push({ text, kind })
  }

  const statuses: Poe1ModLine[] = []
  if (item.itemLevel != null) statuses.push({ kind: 'info', text: 'Item Level: ' + item.itemLevel })
  if (item.influences?.length) statuses.push({ kind: 'info', text: item.influences.join(' · ') })
  if (item.synthesised) statuses.push({ kind: 'synthesised', text: 'Synthesised Item' })
  if (item.fractured) statuses.push({ kind: 'fractured', text: 'Fractured Item' })
  if (item.veiled && !lines.some(m => m.kind === 'veiled')) statuses.push({ kind: 'veiled', text: 'Veiled Item' })
  if (item.corrupted || raw.corrupted || lines.some(m => m.corrupted)) {
    statuses.push({ kind: 'corrupted', text: 'Corrupted' })
  }
  return { sections: Object.values(groups).filter(group => group.length), statuses }
}

export function buildPoe1ItemPresentation(item: CharacterProfileItem, rawItem?: unknown): Poe1ItemPresentation {
  const raw = asRecord(rawItem)
  const title = getItemDisplayName(item)
  const type = item.typeLine.trim() || item.baseType?.trim()
  const frame = item.rarity || readString(raw.frameTypeId) || getFrameTypeLabel(item.frameType, null)
  const requirements = fields(raw.requirements, item.requirements, true)
  return {
    title,
    baseLine: type && type !== title ? type : null,
    rarity: rarities.find(r => r === frame.toLowerCase()) ?? 'normal',
    properties: fields(raw.properties, item.properties),
    requirements: requirements.length ? [label('Requires '), ...joinParts(requirements)] : [],
    ...modifiers(item, raw),
  }
}
