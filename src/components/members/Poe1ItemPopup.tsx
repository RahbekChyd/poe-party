import { Modal } from '@heroui/react/modal'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { CharacterProfileItem } from '../../lib/character-profile'
import { buildPoe1ItemPresentation, type Poe1ModLine, type Poe1TextPart } from '../../lib/poe1-item-presentation'
import './poe1-item-popup.css'

function ItemText({ parts }: { parts: Poe1TextPart[] }) {
  return (
    <p>
      {parts.map(({ text, color }, index) => (
        <span key={index} data-color={color}>{text}</span>
      ))}
    </p>
  )
}

function ModifierGroup({ lines, statuses = false }: { lines: Poe1ModLine[]; statuses?: boolean }) {
  return (
    <div className={statuses ? undefined : 'poe1-item__mods'}>
      {lines.map(({ text, kind }, index) => (
        <p key={index} data-mod={kind} title={statuses ? undefined : `${kind} modifier`}>
          {text}
        </p>
      ))}
    </div>
  )
}

export function Poe1ItemPopup({ item, rawItem, view, children }: {
  item: CharacterProfileItem
  rawItem: unknown
  view: 'tooltip' | 'dialog'
  children?: ReactNode
}) {
  const { title, baseLine, rarity, properties, requirements, sections, statuses } =
    buildPoe1ItemPresentation(item, rawItem)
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
    <div ref={popup} className="poe1-item" data-rarity={rarity}>
      <div className="poe1-item__header">
        {view === 'dialog' ? <Modal.Heading>{title}</Modal.Heading> : <p>{title}</p>}
        {baseLine && <p>{baseLine}</p>}
      </div>
      <div className="poe1-item__content">
        {properties.length > 0 && (
          <div>
            {properties.map((parts, index) => <ItemText key={index} parts={parts} />)}
          </div>
        )}
        {requirements.length > 0 && <ItemText parts={requirements} />}
        {sections.map((lines, index) => <ModifierGroup key={index} lines={lines} />)}
        {statuses.length > 0 && <ModifierGroup lines={statuses} statuses />}
        {children}
      </div>
      {clipped && <p className="poe1-item__more">Select item for full details</p>}
    </div>
  )
}
