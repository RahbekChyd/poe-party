import { normalizePoeItemModLines } from './poe-item-mods.ts'

// These helpers also run in the browser to recover display fields on old
// snapshots. Never return raw provider objects, including inside arrays.
export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

export function asText(value: unknown) {
  return typeof value === 'string' && value.trim() ? value : null
}

export function isIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export function mapPoeProperties(properties: unknown, game: 'poe1' | 'poe2') {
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
      ...(game === 'poe1' && typeof property.progress === 'number' && Number.isFinite(property.progress)
        && { progress: property.progress }),
    }
  }).filter(property => property.name || property.values.length || (game === 'poe1' && property.displayMode === 4))
}

export function mapPoeModifiers<K extends string>(entries: unknown, modifierFlags: readonly K[]) {
  const lines: string[] = []
  const flags: Partial<Record<K, boolean>>[] = []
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

export function mapSocketedItem(
  item: Record<string, unknown>, properties: ReturnType<typeof mapPoeProperties>,
  label: (name: string) => string = name => name,
) {
  const level = properties.find(p => label(p.name) === 'Level')?.values[0]
  return {
    id: asText(item.id),
    name: asText(item.name) ?? '',
    typeLine: asText(item.typeLine) ?? asText(item.baseType) ?? '',
    icon: asText(item.socketedIcon) ?? asText(item.icon),
    support: item.support === true,
    socket: isIndex(item.socket) ? item.socket : undefined,
    level: Number(level?.match(/^\s*(\d+)\b/)?.[1]) || null,
    quality: properties.find(p => label(p.name) === 'Quality')?.values[0] ?? null,
  }
}
