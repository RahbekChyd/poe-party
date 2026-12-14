import {
  POE1_EXCHANGE_TYPES,
  parseNinjaExchangeResponse,
} from '../../supabase/functions/_shared/ninja-economy'
import { asRecord, readNumber, readString } from './parse-helpers'
import type { PoeGame } from './poe-game'
import { normalizePoeItemImageUrl } from './poe-item-image'

interface NinjaItemLine {
  name: string
  icon?: string
}

interface NinjaItemOverviewResponse {
  lines: NinjaItemLine[]
}

export const POE2_EXCHANGE_CATEGORIES = {
  Currency: 'Currency',
  Fragments: 'Fragments',
  Abyss: 'Abyssal Bones',
  UncutGems: 'Uncut Gems',
  LineageSupportGems: 'Lineage Gems',
  Essences: 'Essences',
  SoulCores: 'Soul Cores',
  Idols: 'Idols',
  Runes: 'Runes',
  Ritual: 'Omens',
  Expedition: 'Expedition',
  Delirium: 'Liquid Emotions',
  Breach: 'Catalysts',
  Verisium: 'Verisium',
} as const

type Poe2ExchangeType = keyof typeof POE2_EXCHANGE_CATEGORIES
const POE2_EXCHANGE_TYPES = Object.keys(POE2_EXCHANGE_CATEGORIES) as Poe2ExchangeType[]

export type NinjaExchangeType =
  | (typeof POE1_EXCHANGE_TYPES)[number]
  | Poe2ExchangeType

export interface NinjaPriceMap {
  byName: Map<string, number>
  divinePrice: number | null
  failedCategories: string[]
}

export interface NinjaExchangeEntry {
  id: string
  name: string
  icon: string | null
  primaryValue: number
}

interface NinjaExchangeQuote {
  primary: string | null
  primaryLabel: string | null
  rates: Record<string, unknown>
}

export interface NinjaMarketSection extends NinjaExchangeQuote {
  type: Poe2ExchangeType
  entries: NinjaExchangeEntry[]
}

export interface NinjaMarketOverview {
  sections: NinjaMarketSection[]
  failedCategories: Poe2ExchangeType[]
}

export interface NinjaSkillGemIcon {
  name: string
  icon: string
}

function getNinjaPrefix(game: PoeGame): '/poe1' | '/poe2' {
  return game === 'poe2' ? '/poe2' : '/poe1'
}

function getExchangeTypes(game: PoeGame): readonly NinjaExchangeType[] {
  return game === 'poe2' ? POE2_EXCHANGE_TYPES : POE1_EXCHANGE_TYPES
}

function buildNinjaPath(game: PoeGame, path: string): string {
  return `${getNinjaPrefix(game)}${path}`
}

export async function fetchNinjaEconomyLeagueIds(game: PoeGame): Promise<string[]> {
  const response = await ninjaGet<unknown>(buildNinjaPath(game, '/api/economy/leagues'))
  if (!Array.isArray(response)) throw new Error('Invalid poe.ninja economy leagues')

  return response.map((league: unknown) => {
    if (league === null || typeof league !== 'object' || !('id' in league) ||
        typeof league.id !== 'string' || !league.id) {
      throw new Error('Invalid poe.ninja economy league ID')
    }
    return league.id
  })
}

function fetchNinjaExchange(
  league: string,
  type: NinjaExchangeType,
  game: PoeGame,
): Promise<unknown> {
  return ninjaGet<unknown>(
    buildNinjaPath(
      game,
      `/api/economy/exchange/current/overview?league=${encodeURIComponent(league)}&type=${type}`,
    ),
  )
}

function parsePoe2Exchange(value: unknown, includeReferenceCurrencies: boolean): NinjaExchangeQuote & { entries: NinjaExchangeEntry[] } {
  const response = asRecord(value)
  if (!Array.isArray(response.lines) || !Array.isArray(response.items)) throw new Error('Invalid PoE2 exchange response')
  const core = asRecord(response.core)
  const primary = readString(core.primary)
  const rates = asRecord(core.rates)
  const referenceItems = Array.isArray(core.items) ? core.items.map(asRecord) : []
  const items = new Map<string, Record<string, unknown>>()
  for (const item of [...referenceItems, ...response.items.map(asRecord)]) {
    const id = readString(item.id)
    if (id) items.set(id, { ...items.get(id), ...item })
  }

  const quote = { primary, primaryLabel: primary ? readString(items.get(primary)?.name) : null, rates }
  const entries = new Map<string, NinjaExchangeEntry>()
  const addEntry = (id: string, value: number) => {
    const item = items.get(id)
    const name = readString(item?.name)
    if (name) entries.set(id, {
      id,
      name,
      icon: normalizePoeItemImageUrl(readString(item?.icon) ?? readString(item?.image), 'ninja'),
      primaryValue: value,
    })
  }
  for (const line of response.lines.map(asRecord)) {
    const id = readString(line.id)
    const value = readNumber(line.primaryValue)
    if (id && value != null && value > 0) addEntry(id, value)
  }
  if (includeReferenceCurrencies && primary) {
    for (const item of referenceItems) {
      const id = readString(item.id)
      if (!id || entries.has(id)) continue
      const rate = getNinjaConversionRate(quote, id)
      if (rate && Number.isFinite(1 / rate)) addEntry(id, 1 / rate)
    }
  }
  return { ...quote, entries: Array.from(entries.values()) }
}

export function getNinjaConversionRate(quote: NinjaExchangeQuote, currency: string): number | null {
  if (!quote.primary) return null
  if (quote.primary === currency) return 1
  const rate = readNumber(quote.rates[currency])
  return rate != null && rate > 0 ? rate : null
}

const CURRENCY_LABELS = new Map([['chaos', 'c'], ['divine', 'div'], ['exalted', 'ex']])

export function getNinjaMarketPriceDisplay(
  quote: NinjaExchangeQuote,
  display: 'exalted' | 'divine',
) {
  const rate = getNinjaConversionRate(quote, display)
  const unit = rate ? display : quote.primary
  if (!unit) return null
  const label = CURRENCY_LABELS.get(unit) ?? quote.primaryLabel
  return label ? { unit, label, rate: rate ?? 1 } : null
}

export function formatNinjaMarketAmount(amount: number, unit: string): string | null {
  if (!Number.isFinite(amount) || amount <= 0) return null
  const isDivine = unit === 'divine'
  const minimum = isDivine ? 0.1 : 1
  const format = { maximumFractionDigits: isDivine ? 1 : 0 }
  return amount < minimum
    ? `<${minimum.toLocaleString(undefined, format)}`
    : amount.toLocaleString(undefined, format)
}

export function formatNinjaMarketPrice(
  primaryValue: number,
  quote: NinjaExchangeQuote,
  display: 'exalted' | 'divine',
): string | null {
  const price = getNinjaMarketPriceDisplay(quote, display)
  if (!price) return null
  const value = formatNinjaMarketAmount(primaryValue * price.rate, price.unit)
  return value == null ? null : `${value} ${price.label}`
}

export async function fetchNinjaExchangeEntries(
  league: string,
  type: NinjaExchangeType,
  game: PoeGame = 'poe1',
): Promise<NinjaExchangeEntry[]> {
  const response = await fetchNinjaExchange(league, type, game)
  if (game === 'poe1') return parseNinjaExchangeResponse(response, type === 'Currency')
  const quote = parsePoe2Exchange(response, type === 'Currency')
  const chaosRate = getNinjaConversionRate(quote, 'chaos')
  if (!chaosRate) throw new Error('PoE2 Chaos Orb rate unavailable')
  return quote.entries.flatMap((entry) => {
    const primaryValue = entry.primaryValue * chaosRate
    return Number.isFinite(primaryValue) ? [{ ...entry, primaryValue }] : []
  })
}

export async function fetchAllNinjaPrices(
  league: string,
  game: PoeGame = 'poe1',
): Promise<NinjaPriceMap> {
  const byName = new Map<string, number>()
  const failedCategories: string[] = []
  const exchangeResponses = await mapLimited(getExchangeTypes(game), async (type) => {
    try {
      return await fetchNinjaExchangeEntries(league, type, game)
    } catch {
      failedCategories.push(type)
      return []
    }
  })

  for (const response of exchangeResponses) {
    for (const entry of response) {
      byName.set(entry.name, entry.primaryValue)
    }
  }

  return {
    byName,
    divinePrice: byName.get('Divine Orb') ?? null,
    failedCategories,
  }
}

export async function fetchNinjaMarketOverview(
  league: string,
): Promise<NinjaMarketOverview> {
  const results = await mapLimited(POE2_EXCHANGE_TYPES, async (type) => {
    try {
      const quote = parsePoe2Exchange(await fetchNinjaExchange(league, type, 'poe2'), type === 'Currency')
      return { type, ...quote, entries: quote.entries.sort((left, right) => right.primaryValue - left.primaryValue) }
    } catch {
      return null
    }
  })
  const sections = results.filter((section) => section !== null)
  if (sections.length === 0) throw new Error('Market prices unavailable')

  return {
    sections: sections.filter(({ entries }) => entries.length > 0),
    failedCategories: POE2_EXCHANGE_TYPES.filter((_, index) => results[index] === null),
  }
}

export async function fetchNinjaSkillGemIcons(
  game: PoeGame = 'poe1',
): Promise<NinjaSkillGemIcon[]> {
  const response = await ninjaGet<NinjaItemOverviewResponse>(
    buildNinjaPath(game, '/api/economy/stash/current/item/overview?league=Standard&type=SkillGem'),
  )

  const seen = new Set<string>()
  const result: NinjaSkillGemIcon[] = []

  for (const line of response.lines) {
    if (!line.name || !line.icon) continue
    const key = line.name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push({ name: line.name, icon: line.icon })
  }

  return result
}

async function ninjaGet<T>(path: string): Promise<T> {
  const res = await fetch(`/api/ninja${path}`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`poe.ninja API error: ${res.status} ${path}`)
  return res.json() as Promise<T>
}

export async function mapLimited<T, R>(
  values: readonly T[],
  mapper: (value: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(values.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(3, values.length) }, async () => {
      while (next < values.length) {
        const index = next++
        results[index] = await mapper(values[index])
      }
    }),
  )
  return results
}
