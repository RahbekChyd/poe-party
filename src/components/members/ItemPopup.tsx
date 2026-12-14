import { Modal } from '@heroui/react/modal'
import { useEffect, useRef, useState } from 'react'
import type { CharacterProfileItem } from '../../lib/character-profile'
import { buildItemPresentation, type ItemModLine, type ItemPresentation, type ItemTextPart } from '../../lib/item-presentation'
import type { PoeGame } from '../../lib/poe-game'
import { PoeItemImage } from '../shared/PoeItemImage'
import { BuiltInSupport, Poe1Sockets } from './Poe1Sockets'
import './item-popup.css'

function ItemText({ parts }: { parts: ItemTextPart[] }) {
  if (!parts.length) return <hr className="poe-item__separator" />
  return (
    <p>
      {parts.map(({ text, color, progress }, index) => (
        <span key={index} data-color={color}>
          {text}
          {progress != null && <progress aria-label={text || 'Progress'} value={progress} max={1} />}
        </span>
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
      {section === 'bonded' && <h3>Bonded effects (conditional)</h3>}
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
        {sockets.map(({ item, position, requirements = [] }, index) => {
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
                  {(stats || requirements.length > 0) && (
                    <div className="poe-item__stats">
                      {stats && <p>{stats}</p>}
                      <TextGroup lines={requirements} />
                    </div>
                  )}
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
    supportGemRequirements, grantedSkills, sections, statuses, sockets, skillDescription, skillPages,
    socketLayout, builtInSupport,
  } = buildItemPresentation(item, rawItem, game)
  const skill = game === 'poe2' && item.slot === 'Skill'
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
        {skill && <Poe2Sockets sockets={sockets} skill />}
        <TextGroup lines={grantedSkills} />
        {builtInSupport && <BuiltInSupport support={builtInSupport} />}
        {skillDescription && <p className="poe-item__skill-description">{skillDescription}</p>}
        {skillPages.map((page, index) => {
          const showName = page.name && (skillPages.length > 1 || page.name.toLowerCase() !== title.toLowerCase())
          const description = page.description !== skillDescription && page.description
          if (!showName && !description && !page.properties.length && !page.stats.length) return null
          return (
            <div className="poe-item__skill-page" key={index}>
              {showName && <h3>{page.name}</h3>}
              {description && <p className="poe-item__skill-description">{description}</p>}
              <TextGroup lines={page.properties} />
              {page.stats.map((stat, i) => <p key={i} className="poe-item__skill-stat">{stat}</p>)}
            </div>
          )
        })}
        {sections.map((lines, index) => <ModifierGroup key={index} lines={lines} />)}
        {statuses.length > 0 && <ModifierGroup lines={statuses} statuses />}
        {game === 'poe2' && !skill && <Poe2Sockets sockets={sockets} skill={false} />}
        {game === 'poe1' && <Poe1Sockets layout={socketLayout} sockets={sockets} />}
      </div>
      {clipped && <p className="poe-item__more">Select item for full details</p>}
    </div>
  )
}
