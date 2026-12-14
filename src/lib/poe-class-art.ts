import type { PoeGame } from './poe-game'
import { getAscendancyLabel } from './character-profile'
import { POE2_PORTRAIT_EXPORT_REVISION, POE2_PORTRAIT_SHEETS } from './poe2-portrait-sheets'

export const POE_CLASS_ART_DIRECTORIES = {
  classes: '/class-art/classes',
  ascendancies: '/class-art/ascendancies',
} as const

const CLASS_IMAGE_NAMES: Record<string, string> = {
  Marauder: 'Marauder',
  Ranger: 'Ranger',
  Witch: 'Witch',
  Duelist: 'Duelist',
  Templar: 'Templar',
  Shadow: 'Shadow',
  Scion: 'Scion',
}

const ASCENDANCY_IMAGE_NAMES: Record<string, string> = {
  Juggernaut: 'Juggernaut',
  Berserker: 'Berserker',
  Chieftain: 'Chieftain',
  Raider: 'Raider',
  Deadeye: 'Deadeye',
  Pathfinder: 'Pathfinder',
  Necromancer: 'Necromancer',
  Occultist: 'Occultist',
  Elementalist: 'Elementalist',
  Slayer: 'Slayer',
  Gladiator: 'Gladiator',
  Champion: 'Champion',
  Inquisitor: 'Inquisitor',
  Hierophant: 'Hierophant',
  Guardian: 'Guardian',
  Assassin: 'Assassin',
  Saboteur: 'Saboteur',
  Trickster: 'Trickster',
  Ascendant: 'Ascendant',
}

function buildAssetPath(directory: string, fileName: string): string {
  const baseUrl = import.meta.env.BASE_URL ?? '/'
  const normalizedBaseUrl = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl
  return `${normalizedBaseUrl}${directory}/${fileName}.png`
}

export function getPoeClassImagePath(className: string | null): string | null {
  if (!className || !Object.prototype.hasOwnProperty.call(CLASS_IMAGE_NAMES, className)) return null
  const fileName = CLASS_IMAGE_NAMES[className]
  return fileName ? buildAssetPath(POE_CLASS_ART_DIRECTORIES.classes, fileName) : null
}

export function getPoeAscendancyImagePath(ascendancy: string | null): string | null {
  if (!ascendancy || !Object.prototype.hasOwnProperty.call(ASCENDANCY_IMAGE_NAMES, ascendancy)) return null
  const fileName = ASCENDANCY_IMAGE_NAMES[ascendancy]
  return fileName ? buildAssetPath(POE_CLASS_ART_DIRECTORIES.ascendancies, fileName) : null
}

export interface PoePortraitImage {
  src: string
  frame?: { column: number; row: number; columns: number; rows: number }
}

export interface PoePortrait {
  game: PoeGame
  className: string | null
  ascendancy: string | null
  image: PoePortraitImage | null
}

const POE2_PORTRAIT_ASSETS = `https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/${POE2_PORTRAIT_EXPORT_REVISION}/assets`
const poe2ClassSheets = new Map(
  Object.entries(POE2_PORTRAIT_SHEETS).map(([className, sheet]) => [
    className.toLowerCase(),
    { ...sheet, className, src: `${POE2_PORTRAIT_ASSETS}/background-${className.toLowerCase()}.webp` },
  ]),
)
const poe2AscendancyLookup = new Map<string, { classKey: string; slot: number }>()
for (const [classKey, { ascendancies }] of poe2ClassSheets) {
  ascendancies.forEach(([id, name], index) => {
    const entry = { classKey, slot: index + 1 }
    poe2AscendancyLookup.set(id.toLowerCase(), entry)
    if (name) poe2AscendancyLookup.set(name.toLowerCase(), entry)
  })
}

export function getPoePortrait(
  className: string | null,
  ascendancyClass: number | null,
  game: PoeGame = 'poe1',
): PoePortrait {
  if (game === 'poe1') {
    const ascendancy = getAscendancyLabel(className, ascendancyClass, game)
    const src = getPoeAscendancyImagePath(ascendancy) ?? getPoeClassImagePath(className)
    return { game, className, ascendancy, image: src ? { src } : null }
  }

  const classKey = className?.trim().toLowerCase() ?? ''
  const ascendancyMatch = poe2AscendancyLookup.get(classKey)
  const sheet = poe2ClassSheets.get(ascendancyMatch?.classKey ?? classKey)
  if (!sheet) return { game, className, ascendancy: null, image: null }

  const requestedSlot = ascendancyMatch?.slot ?? ascendancyClass ?? 0
  const ascendancy = sheet.ascendancies[requestedSlot - 1]?.[1] ?? null
  const slot = ascendancy ? requestedSlot : 0
  const { columns, rows, src } = sheet

  return {
    game,
    className: sheet.className,
    ascendancy,
    image: {
      src,
      frame: { column: slot % columns, row: Math.floor(slot / columns), columns, rows },
    },
  }
}
