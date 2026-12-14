import gemColorLookup from '../../assets/poe_gem_color_lookup.json'
import type { CharacterProfileItem } from '../../lib/character-profile'
import { PoeItemImage } from '../shared/PoeItemImage'

function getSocketColorStyle(color: string | null): { backgroundColor: string } {
  const normalized = color?.toUpperCase() ?? null
  switch (normalized) {
    case 'S':
    case 'R':
    case 'STRENGTH':
      return { backgroundColor: '#d20000' }
    case 'D':
    case 'G':
    case 'DEXTERITY':
      return { backgroundColor: '#46a239' }
    case 'I':
    case 'B':
    case 'INTELLIGENCE':
      return { backgroundColor: '#8888ff' }
    case 'W':
      return { backgroundColor: '#f5f5f5' }
    case 'A':
    case 'ABYSS':
      return { backgroundColor: '#f59e0b' }
    default:
      return { backgroundColor: '#94a3b8' }
  }
}

function getGemTextColorClassByName(gemName: string): string {
  const colorMap = gemColorLookup as Record<string, string>
  const normalizedName = gemName.replace(/\s+Support\s*$/i, '').trim()
  const color = colorMap[gemName] ?? colorMap[normalizedName] ?? null
  switch (color) {
    case 'red': return 'text-[#e06a6a]'
    case 'green': return 'text-[#46a239]'
    case 'blue': return 'text-[#8888ff]'
    default: return 'text-[#8888ff]'
  }
}

function LinkedGemSocketRow({ item }: { item: CharacterProfileItem }) {
  if (!item.sockets?.length) return null

  return (
    <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
      {item.sockets.map((socket, index) => {
        const nextSocket = item.sockets[index + 1]
        const linked = nextSocket && nextSocket.group === socket.group
        return (
          <div key={`${socket.group}-${index}`} className="flex items-center gap-1">
            <span
              className="h-3.5 w-3.5 rounded-full border border-white/40 shadow-[0_0_10px_rgba(255,255,255,0.18)]"
              style={getSocketColorStyle(socket.color)}
              title={socket.color ?? 'Unknown'}
            />
            {linked ? <span className="bg-amber-200/70 h-0.5 w-3 rounded-full" /> : null}
          </div>
        )
      })}
    </div>
  )
}

function SocketedGemList({ item }: { item: CharacterProfileItem }) {
  return (
    <div className="mt-2 flex flex-wrap justify-center gap-1">
      {item.socketedItems.map((gem, index) => {
        const socket = item.sockets?.[index]
        const colorClass = getGemTextColorClassByName(gem.name || gem.typeLine)
        return (
          <span
            key={gem.id ?? `${gem.typeLine}:${index}`}
            className={`border-divider bg-content1 inline-flex max-w-full items-center gap-1 rounded-full border py-0.5 pr-2 pl-0.5 text-xs leading-4 ${colorClass}`}
          >
            {(gem.icon || socket) && (
              <PoeItemImage
                src={gem.icon}
                className="h-4 w-4 shrink-0 rounded-full"
                fallback={socket && (
                  <span
                    className="h-3 w-3 rounded-full border border-white/30"
                    style={getSocketColorStyle(socket.color)}
                  />
                )}
              />
            )}
            <span className="min-w-0 wrap-anywhere">
              {gem.name || gem.typeLine}
              {gem.level != null ? ` ${gem.level}` : ''}
              {gem.quality ? ` (${gem.quality})` : ''}
            </span>
          </span>
        )
      })}
    </div>
  )
}

export function Poe1Sockets({ item }: { item: CharacterProfileItem }) {
  if (!item.sockets?.length && !item.socketedItems?.length) return null

  return (
    <div className="font-sans [&>div:first-child]:mt-0">
      <LinkedGemSocketRow item={item} />
      {item.socketedItems?.length > 0 && <SocketedGemList item={item} />}
    </div>
  )
}
