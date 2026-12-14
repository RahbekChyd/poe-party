import { Modal } from '@heroui/react/modal'
import { useEffect, useRef, useState } from 'react'
import type { CharacterProfileItem } from '../../lib/character-profile'
import { buildItemPresentation, type ItemModLine, type ItemPresentation, type ItemTextPart } from '../../lib/item-presentation'
import type { PoeGame } from '../../lib/poe-game'
import { PoeItemImage } from '../shared/PoeItemImage'
import { Poe1Sockets } from './Poe1Sockets'
import './item-popup.css'

function ItemText({ parts }: { parts: ItemTextPart[] }) {
  return (
    <p>
      {parts.map(({ text, color }, index) => (
        <span key={index} data-color={color}>{text}</span>
      ))}
    </p>
  )
}

function TextGroup({ lines }: { lines: ItemTextPart[][] }) {
  if (!lines.length) return null
  return <div>{lines.map((parts, index) => <ItemText key={index} parts={parts} />)}</div>
}

function ModifierGroup({ lines, statuses = false }: { lines: ItemModLine[]; statuses?: boolean }) {
  const section = statuses ? undefined : lines[0]?.kind
  return (
    <div data-section={section}>
      {section === 'rune' && <h3>Rune effects</h3>}
      {section === 'bonded' && <h3>Bonded effects</h3>}
      {lines.map(({ text, kind }, index) => (
        <p
          key={index}
          data-mod={kind}
          title={statuses || kind === 'unclassified' || kind === 'combined' ? undefined : `${kind} modifier`}
        >
          {text}
        </p>
      ))}
    </div>
  )
}

function Poe2Sockets({ sockets, skill }: { sockets: ItemPresentation['sockets']; skill: boolean }) {
  if (!sockets.length) return null
  const heading = skill ? 'Supports' : 'Sockets'
  return (
    <div>
      <h3>{heading}</h3>
      <ul className="poe-item__sockets" aria-label={heading}>
        {sockets.map(({ item, position }, index) => {
          const stats = [
            item?.level != null && `Level ${item.level}`,
            item?.quality && `${item.quality} Quality`,
          ].filter(Boolean).join(' · ')
          return (
            <li
              key={index}
              data-position={position}
              title={position != null ? `Socket ${position + 1}` : undefined}
            >
              {item ? (
                <>
                  <PoeItemImage src={item.icon} className="size-6" fallback={<span className="poe-item__missing-icon" />} />
                  <span>{item.name || item.typeLine || (skill ? 'Support' : 'Socketed item')}</span>
                  {stats && <span className="poe-item__stats">{stats}</span>}
                </>
              ) : (
                <>
                  <span className="poe-item__empty" aria-hidden="true" />
                  <span>{skill ? 'Empty support socket' : 'Empty socket'}</span>
                </>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function ItemPopup({ game, item, rawItem, view }: {
  game: PoeGame
  item: CharacterProfileItem
  rawItem: unknown
  view: 'tooltip' | 'dialog'
}) {
  const {
    title, baseLine, rarity, properties, requirements, weaponRequirements,
    supportGemRequirements, grantedSkills, sections, statuses, sockets,
  } = buildItemPresentation(item, rawItem, game)
  const requirementLines = [requirements, ...weaponRequirements, ...supportGemRequirements].filter(line => line.length)
  const popup = useRef<HTMLDivElement>(null)
  const [clipped, setClipped] = useState(false)

  // React Aria positions the tooltip and can constrain it further than the viewport.
  useEffect(() => {
    const itemBox = popup.current
    const tooltip = itemBox?.parentElement
    if (view !== 'tooltip' || !itemBox || !tooltip) return
    const observer = new ResizeObserver(() => setClipped(itemBox.offsetHeight > tooltip.clientHeight))
    observer.observe(tooltip)
    observer.observe(itemBox)
    return () => observer.disconnect()
  }, [view])

  return (
    <div ref={popup} className="poe-item" data-game={game} data-rarity={rarity}>
      <div className="poe-item__header">
        {view === 'dialog' ? <Modal.Heading>{title}</Modal.Heading> : <p>{title}</p>}
        {baseLine && <p>{baseLine}</p>}
      </div>
      <div className="poe-item__content">
        <TextGroup lines={properties} />
        <TextGroup lines={requirementLines} />
        <TextGroup lines={grantedSkills} />
        {sections.map((lines, index) => <ModifierGroup key={index} lines={lines} />)}
        {statuses.length > 0 && <ModifierGroup lines={statuses} statuses />}
        {game === 'poe2'
          ? <Poe2Sockets sockets={sockets} skill={item.slot === 'Skill'} />
          : <Poe1Sockets item={item} />}
      </div>
      {clipped && <p className="poe-item__more">Select item for full details</p>}
    </div>
  )
}
