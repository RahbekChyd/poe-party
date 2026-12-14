import { setTimeout as delay } from 'node:timers/promises'
import type { PoeRealm } from './poe-game.ts'

const POE_API_BASE = 'https://api.pathofexile.com'
const MAX_RETRIES = 3
const DEFAULT_RETRY_DELAY_MS = 1500
const MIN_REQUEST_GAP_MS = 500

let nextAvailableRequestAt = 0

type CharacterRealm = PoeRealm | 'xbox' | 'sony'

function characterPath(realm?: CharacterRealm): string {
  return realm && realm !== 'pc' ? `/character/${realm}` : '/character'
}

export class PoeApiClient {
  private accessToken: string

  constructor(accessToken: string) {
    this.accessToken = accessToken
  }

  private async waitForTurn(signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted()
    const now = Date.now()
    const waitMs = Math.max(0, nextAvailableRequestAt - now)
    if (waitMs > 0) {
      await delay(waitMs, undefined, { signal })
    }
  }

  private scheduleNextRequest(delayMs = MIN_REQUEST_GAP_MS): void {
    nextAvailableRequestAt = Math.max(nextAvailableRequestAt, Date.now()) + delayMs
  }

  private logRateLimitHeaders(path: string, res: Response): void {
    const clientLimit = res.headers.get('X-Rate-Limit-Client')
    const clientState = res.headers.get('X-Rate-Limit-Client-State')
    const accountLimit = res.headers.get('X-Rate-Limit-Account')
    const accountState = res.headers.get('X-Rate-Limit-Account-State')
    const retryAfter = res.headers.get('Retry-After')

    if (clientLimit || clientState || accountLimit || accountState || retryAfter) {
      console.warn('PoE API rate limit headers:', {
        path,
        status: res.status,
        clientLimit,
        clientState,
        accountLimit,
        accountState,
        retryAfter,
      })
    }
  }

  private getRetryDelayMs(res: Response, attempt: number): number {
    const retryAfter = res.headers.get('Retry-After')
    const parsed = retryAfter ? Number(retryAfter) : NaN
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed * 1000
    }

    return DEFAULT_RETRY_DELAY_MS * attempt
  }

  private buildUrl(path: string, params?: Record<string, string>): string {
    const url = new URL(`${POE_API_BASE}${path}`)
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        if (value) url.searchParams.set(key, value)
      }
    }
    return url.toString()
  }

  private async fetch<T>(
    path: string,
    params?: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<T> {
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
      await this.waitForTurn(signal)
      const res = await fetch(this.buildUrl(path, params), {
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'User-Agent': 'poe-group-tool/1.0 (contact: your-email@example.com)',
        },
        signal,
      })

      this.logRateLimitHeaders(path, res)

      if (res.ok) {
        this.scheduleNextRequest()
        return res.json() as Promise<T>
      }

      const text = await res.text()
      if (res.status === 429 && attempt < MAX_RETRIES) {
        this.scheduleNextRequest(this.getRetryDelayMs(res, attempt))
        continue
      }

      this.scheduleNextRequest()
      throw new Error(`PoE API error ${res.status}: ${text}`)
    }

    throw new Error('PoE API request failed after retries')
  }

  async getProfile(): Promise<{ uuid: string; name: string; realm: string }> {
    return this.fetch('/profile')
  }

  async getCharacters(realm?: CharacterRealm): Promise<{ characters: PoeCharacter[] }> {
    return this.fetch(characterPath(realm))
  }

  async getCharacter(
    name: string,
    realm?: CharacterRealm,
  ): Promise<{ character: PoeCharacterDetail | null }> {
    return this.fetch(`${characterPath(realm)}/${encodeURIComponent(name)}`)
  }

  async getAccountLeagues(signal?: AbortSignal, realm?: PoeRealm): Promise<{ leagues: PoeLeague[] }> {
    const path = realm === 'poe2' ? '/account/leagues/poe2' : '/account/leagues'
    return this.fetch(path, undefined, signal)
  }

  async getLeagueAccount(
    league: string,
    realm?: string,
  ): Promise<{ league_account: PoeLeagueAccount | null }> {
    return this.fetch(
      `/league-account/${encodeURIComponent(league)}`,
      realm ? { realm } : undefined,
    )
  }

  async listStashes(league: string): Promise<{ stashes: PoeStashTab[] }> {
    return this.fetch(`/stash/${encodeURIComponent(league)}`)
  }

  async getStash(
    league: string,
    stashId: string,
    substashId?: string,
  ): Promise<{ stash: PoeStashTabWithItems }> {
    const subPath = substashId ? `/${substashId}` : ''
    return this.fetch(`/stash/${encodeURIComponent(league)}/${stashId}${subPath}`)
  }
}

// Minimal types for Edge Function use (no import from src/)
export interface PoeCharacter {
  id: string
  name: string
  realm: string
  class: string
  ascendancyClass: number
  level: number
  experience: number
  league: string
  current?: boolean
}

export interface PoeCharacterDetail extends PoeCharacter {
  items?: PoeItem[]
  equipment?: PoeItem[]
  skills?: PoeItem[]
  inventory?: PoeItem[]
  jewels?: PoeItem[]
  guardian?: PoeItem[]
  wickerman?: PoeItem[]
  passives?: {
    hashes?: number[]
    hashes_ex?: number[]
    mastery_effects?: Record<string, number>
    jewel_data?: Record<string, PoeItemJewelData>
    bandit_choice?: string
    pantheon_major?: string
    pantheon_minor?: string
    alternate_ascendancy?: string | number
    skill_overrides?: Record<string, unknown>
    specialisations?: Partial<Record<'set1' | 'set2' | 'set3', number[]>>
  }
  metadata?: {
    version?: string
  }
  passiveSkills?: number[]
  hashes?: number[]
  hashes_ex?: number[]
  hashesEx?: number[]
  mastery_effect_pairs?: number[]
  masteryEffectPairs?: number[]
  passive_tree_url?: string
  passiveTreeUrl?: string
  passive_skill_tree_url?: string
}

export interface PoeItemJewelData {
  type?: string
  radius?: number
  radiusMin?: number
  radiusVisual?: string
  subgraph?: {
    groups?: Record<string, unknown>
    nodes?: Record<string, unknown>
  }
}

export interface PoeLeagueAccount {
  atlas_passives?: {
    hashes?: number[]
  }
  atlas_passive_trees?: Array<{
    name: string
    hashes?: number[]
  }>
  atlasPassiveSkills?: number[]
  atlas_passive_skills?: number[]
  atlasPassiveHashes?: number[]
  atlas_passive_hashes?: number[]
  atlasSkillTreeUrl?: string
  atlas_skill_tree_url?: string
  atlas_tree_url?: string
  [key: string]: unknown
}

export interface PoeLeague {
  id: string
  realm: string
  category?: { id: string } | null
  rules?: { id: string }[] | null
  startAt?: string
  endAt?: string | null
  url?: string
}

export interface PoeStashTab {
  id: string
  parent?: string
  folder?: string
  name: string
  type: string
  index: number
  metadata?: {
    public?: boolean
    folder?: boolean
    colour?: string
  }
  children?: PoeStashTab[]
  colour?: { r: number; g: number; b: number }
}

export interface PoeItemProperty {
  name: string
  values: [string, number][]
  displayMode?: number
  suffix?: string
  progress?: number
}

export interface PoeItem {
  id: string
  name: string
  typeLine: string
  baseType?: string
  inventoryId?: string
  rarity?: string
  identified: boolean
  itemLevel: number
  ilvl?: number
  frameType: number
  frameTypeId?: string
  icon: string
  socket?: number
  colour?: string
  socketedIcon?: string
  socketedItems?: PoeItem[]
  stackSize?: number
  maxStackSize?: number
  corrupted?: boolean
  duplicated?: boolean
  mirrored?: boolean
  foilVariation?: number
  split?: boolean
  isRelic?: boolean
  abyssJewel?: boolean
  hybrid?: { baseTypeName: string; isVaalGem?: boolean }
  sanctified?: boolean
  desecrated?: boolean
  mutated?: boolean
  fractured?: boolean
  synthesised?: boolean
  influences?: Record<string, boolean>
  elder?: boolean
  shaper?: boolean
  searing?: boolean
  tangled?: boolean
  sockets?: { group: number; attr?: string; sColour?: string; type?: string; item?: string }[]
  gemSockets?: string[]
  secDescrText?: string
  gemTabs?: {
    name?: string
    pages: { skillName?: string; description?: string; properties?: PoeItemProperty[]; stats?: string[] }[]
  }[]
  properties?: PoeItemProperty[]
  notableProperties?: PoeItemProperty[]
  additionalProperties?: PoeItemProperty[]
  requirements?: PoeItemProperty[]
  weaponRequirements?: PoeItemProperty[]
  supportGemRequirements?: PoeItemProperty[]
  grantedSkills?: PoeItemProperty[]
  utilityMods?: string[]
  implicitMods?: import('./poe-item-mods.ts').PoeItemMod[]
  explicitMods?: import('./poe-item-mods.ts').PoeItemMod[]
  craftedMods?: string[]
  fracturedMods?: string[]
  mutatedMods?: string[]
  crucibleMods?: string[]
  desecratedMods?: string[]
  enchantMods?: string[]
  runeMods?: import('./poe-item-mods.ts').PoeItemMod[]
  bondedMods?: import('./poe-item-mods.ts').PoeItemMod[]
  veiledMods?: string[]
  scourgeMods?: string[]
  veiled?: boolean
  support?: boolean
  monsterLevel?: number
  builtInSupport?: string
  vestigial?: boolean
  doubleCorrupted?: boolean
  unidentifiedTier?: number
  note?: string
  x?: number
  y?: number
  w?: number
  h?: number
}

export interface PoeStashTabWithItems extends PoeStashTab {
  items: PoeItem[]
  children?: PoeStashTabWithItems[]
}
