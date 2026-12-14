import { useQuery } from '@tanstack/react-query'
import { queryKeys } from '../lib/queryKeys'
import type { PoeGame } from '../lib/poe-game'
import { asRecord, readNumber, readString } from '../lib/parse-helpers'
import { normalizePoeItemImageUrl } from '../lib/poe-item-image'
import { mapLimited } from '../lib/poe-ninja-client'

export interface NinjaItemEntry {
  name: string
  icon: string | null
  baseType: string | null
  chaosValue: number | null
}

const POE1_UNIQUE_TYPES = [
  'UniqueWeapon',
  'UniqueArmour',
  'UniqueAccessory',
  'UniqueFlask',
  'UniqueJewel',
] as const

const POE2_UNIQUE_TYPES = [
  'UniqueWeapons',
  'UniqueArmours',
  'UniqueAccessories',
  'UniqueFlasks',
  'UniqueCharms',
  'UniqueJewels',
  'UniqueSanctumRelics',
  'UniqueTablets',
] as const

async function fetchType(game: PoeGame, league: string, type: string, signal: AbortSignal): Promise<NinjaItemEntry[]> {
  const search = new URLSearchParams({ league, type })
  try {
    const res = await fetch(`/api/ninja/${game}/api/economy/stash/current/item/overview?${search}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    })
    if (!res.ok) return []
    const data = asRecord(await res.json())
    if (!Array.isArray(data.lines)) return []

    return data.lines.flatMap((line: unknown) => {
      const item = asRecord(line)
      const name = readString(item.name)
      if (!name) return []
      return [{
        name,
        icon: normalizePoeItemImageUrl(readString(item.icon), 'ninja'),
        baseType: readString(item.baseType),
        chaosValue: game === 'poe1' ? readNumber(item.chaosValue) : null,
      }]
    })
  } catch (error) {
    if (signal.aborted) throw error
    return []
  }
}

export function useNinjaItems(game: PoeGame | null, league: string | null, enabled: boolean) {
  // Keep the existing PoE1 reference catalogue. PoE2 metadata comes from its exact league.
  const catalogueLeague = game === 'poe1' ? 'Standard' : league
  return useQuery<NinjaItemEntry[]>({
    queryKey: queryKeys.ninjaItems(game, catalogueLeague),
    staleTime: 1000 * 60 * 60,
    enabled: enabled && !!game && !!catalogueLeague,
    queryFn: async ({ signal }) => {
      if (!game || !catalogueLeague) return []
      const types = game === 'poe1' ? POE1_UNIQUE_TYPES : POE2_UNIQUE_TYPES
      const results = await mapLimited(types, (type) => fetchType(game, catalogueLeague, type, signal))
      const byName = new Map<string, NinjaItemEntry>()
      for (const item of results.flat()) {
        const existing = byName.get(item.name)
        if (!existing || (!existing.icon && item.icon)) byName.set(item.name, item)
      }
      return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
    },
  })
}
