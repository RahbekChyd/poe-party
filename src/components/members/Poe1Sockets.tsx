import gemColorLookup from '../../assets/poe_gem_color_lookup.json'
import type { CharacterProfileSocket, CharacterProfileSocketedItem } from '../../lib/character-profile'
import type { ItemPresentation } from '../../lib/item-presentation'
import { readStringList } from '../../lib/parse-helpers'
import { PoeItemImage } from '../shared/PoeItemImage'

const socketColors = {
  red: '#d20000', green: '#46a239', blue: '#8888ff', white: '#f5f5f5',
  abyss: '#f59e0b', delve: '#79d3db', unknown: '#94a3b8',
}

function socketColor(color?: string | null): keyof typeof socketColors {
  switch (typeof color === 'string' && color.toUpperCase()) {
    case 'S': case 'R': case 'STRENGTH': return 'red'
    case 'D': case 'G': case 'DEXTERITY': return 'green'
    case 'I': case 'B': case 'INTELLIGENCE': return 'blue'
    case 'W': return 'white'
    case 'A': case 'ABYSS': return 'abyss'
    case 'DV': return 'delve'
    default: return 'unknown'
  }
}

function gemColor(gem: CharacterProfileSocketedItem, name: string) {
  // GGG's gem attribute G is generic (white), unlike the socket colour G.
  const attribute = gem.colour === 'G' ? 'white' : socketColor(gem.colour)
  if (attribute !== 'unknown') return attribute
  const colors: Record<string, string> = gemColorLookup
  return colors[name] ?? colors[name.replace(/\s+Support$/i, '')] ?? colors[gem.hybrid?.baseTypeName ?? '']
}

function canLink(socket: CharacterProfileSocket) {
  const kind = socketColor(socket.color)
  return kind !== 'abyss' && kind !== 'delve'
}

export function BuiltInSupport({ support }: { support: string }) {
  const text = /^Supported by\b/i.test(support) ? support : `Supported by Level 1 ${support}`
  return <p className="poe-item__built-in">{text}</p>
}

type SocketRows = ItemPresentation['sockets']

function LinkedGemSocketRow({ layout, sockets }: { layout: CharacterProfileSocket[]; sockets: SocketRows }) {
  if (!layout.length) return null
  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5">
      {layout.map(({ color, group }, index) => {
        const next = layout[index + 1]
        const kind = socketColor(color)
        const linked = next && Number.isInteger(group) && group >= 0 && next.group === group &&
          canLink(layout[index]) && canLink(next)
        const empty = sockets.some(row => row.position === index && !row.item)
        return (
          <div key={index} className="flex items-center gap-1">
            <span
              role="img"
              aria-label={`Socket ${index + 1}, ${kind}${empty ? ', empty' : ''}${linked ? ', linked to next' : ''}`}
              className="poe-item__socket"
              data-empty={empty}
              data-color-name={kind}
              style={{ color: socketColors[kind] }}
              title={color ?? 'Unknown'}
            />
            {linked && <span className="bg-amber-200/70 h-0.5 w-3 rounded-full" />}
          </div>
        )
      })}
    </div>
  )
}

function SocketEntry({ row, socket }: { row: SocketRows[number]; socket?: CharacterProfileSocket }) {
  const { item, position } = row
  const color = socketColor(socket?.color)
  const abyss = item?.abyssJewel || color === 'abyss'
  const kind = !item ? 'empty' : abyss ? 'abyss' : color === 'delve' ? 'delve' : 'gem'
  const name = item && ((abyss && item.name) || item.typeLine || item.name || 'Socketed item')
  const base = abyss ? item?.typeLine : item?.hybrid?.baseTypeName
  const showBase = base && name !== base && name !== `Vaal ${base}` && name !== `${base} Support`
  return (
    <li
      data-position={position}
      data-kind={kind}
      title={position != null ? `Socket ${position + 1}` : undefined}
      className="max-w-full"
    >
      {item && name ? (
        <>
          <span
            className="poe-item__gem border-divider bg-content1 inline-flex max-w-full items-center gap-1 rounded-full border py-0.5 pr-2 pl-0.5"
            data-color-name={kind === 'gem' ? gemColor(item, name) : kind}
          >
            <PoeItemImage
              src={item.icon}
              className="h-4 w-4 shrink-0 rounded-full"
              fallback={socket
                ? <span className="h-3 w-3 rounded-full border border-white/30" style={{ backgroundColor: socketColors[color] }} />
                : <span className="poe-item__missing-icon" />}
            />
            <span className="min-w-0 wrap-anywhere">
              {name}
              {item.level != null ? ` ${item.level}` : ''}
              {item.quality ? ` (${item.quality})` : ''}
            </span>
          </span>
          {showBase && <p>{base}</p>}
          {abyss && <p className="text-amber-300">Abyss Jewel</p>}
          {item.builtInSupport && <BuiltInSupport support={item.builtInSupport} />}
          {readStringList(item.modifiers).map((mod, index) => <p key={index} data-mod="unclassified">{mod}</p>)}
          {item.corrupted && <p className="text-[#e06a6a]">Corrupted</p>}
        </>
      ) : (
        <span className="inline-flex items-center gap-1 px-1 py-0.5 text-default-500">
          <span className="size-3 rounded-full border" style={{ borderColor: socketColors[color] }} aria-hidden="true" />
          Empty socket
        </span>
      )}
    </li>
  )
}

export function Poe1Sockets({ layout, sockets }: { layout: CharacterProfileSocket[]; sockets: SocketRows }) {
  if (!layout.length && !sockets.length) return null

  return (
    <div className="font-sans">
      <LinkedGemSocketRow layout={layout} sockets={sockets} />
      {sockets.length > 0 && (
        <ul className="poe-item__gems mt-2 flex flex-wrap items-start justify-center gap-1 text-xs leading-4" aria-label="Sockets">
          {sockets.map((row, index) => (
            <SocketEntry key={index} row={row} socket={row.position != null ? layout[row.position] : undefined} />
          ))}
        </ul>
      )}
    </div>
  )
}
