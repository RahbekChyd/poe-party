import { describe, expect, it } from 'vitest'
import type { CharacterProfileItem } from './character-profile'
import { buildPoe1ItemPresentation as present, indexPoe1Items } from './poe1-item-presentation'

const item: CharacterProfileItem = {
  id: 'shield', slot: 'Offhand', name: 'Glyph Charm', typeLine: 'Thorium Spirit Shield',
  baseType: 'Thorium Spirit Shield', icon: null, rarity: null, frameType: 2, itemLevel: null,
  identified: true, corrupted: false, fractured: false, synthesised: false, veiled: false,
  influences: [], note: null, width: 2, height: 2, sockets: [], socketedItems: [],
  properties: [{ name: 'Energy Shield', values: ['77'] }], requirements: [],
  implicitMods: [], explicitMods: [], craftedMods: [], fracturedMods: [],
  enchantMods: [], veiledMods: [], modifiers: [],
}

describe('PoE1 item presentation', () => {
  it('only uses metadata from the matching item in the selected snapshot', () => {
    const raw = { id: 'shield', properties: [{ name: 'Energy Shield', values: [['77', 1]] }] }
    const current = indexPoe1Items({ items: [raw], equipment: [item], jewels: [null, { id: 'jewel' }] })
    const previous = indexPoe1Items({ items: [{ ...raw, id: 'another-shield' }] })
    expect(current.size).toBe(2)
    expect(present(item, current.get('shield')).properties[0][1]).toEqual({ text: '77', color: 'augmented' })
    expect(present(item, previous.get('shield')).properties[0][1]).toEqual({ text: '77', color: 'default' })
  })

  it('formats mixed damage values and saved requirements without duplicating Requires', () => {
    const data = present({
      ...item, requirements: [
        { name: 'Requires Level', values: ['64'] }, { name: 'Str', values: ['44'] },
        { name: 'Dex', values: ['97'] }, { name: 'Int', values: ['128'] },
      ],
    }, { properties: [{ name: 'Elemental Damage', values: [['1-2', 4], ['3-4', 5], ['5-6', 6]] }] })
    expect(data.properties[0].map(p => p.color)).toEqual(['label', 'fire', 'label', 'cold', 'label', 'lightning'])
    expect(data.requirements.map(p => p.text).join('')).toBe('Requires Level\u00a064, 44\u00a0Str, 97\u00a0Dex, 128\u00a0Int')
  })

  it('restores flagged affix order without duplicating split copies or removing repeated lines', () => {
    const saved = {
      ...item, explicitMods: ['ordinary'], craftedMods: ['repeat', 'repeat'], fracturedMods: ['gold'],
      modifiers: ['legacy copy'],
    }
    const data = present(saved, {
      explicitMods: [
        { description: 'repeat', flags: { crafted: true } }, 'ordinary',
        { description: 'gold', flags: { fractured: true } },
        { description: 'repeat', flags: { crafted: true } },
        { description: 'first\r\nsecond', flags: { mutated: true } },
      ],
    })
    expect(data.sections).toEqual([[
      { kind: 'crafted', text: 'repeat' }, { kind: 'explicit', text: 'ordinary' },
      { kind: 'fractured', text: 'gold' }, { kind: 'crafted', text: 'repeat' },
      { kind: 'mutated', text: 'first' }, { kind: 'mutated', text: 'second' },
    ]])
  })

  it('groups known legacy markers and preserves unknown brackets and descriptive text', () => {
    const data = present({ ...item, corrupted: true, modifiers: [
      '[Enchanted] One', 'Two (implicit)', '{fractured}Three', 'Four [CRAFTED]',
      '[Corrupted] [implicit] Five', '[unknown] Six', 'Seven [keyword|name] here',
      'Eight (crafted)', 'Corrupted', '[corrupted]', '[keyword] Nine [crafted]',
    ] })
    expect(data.sections).toEqual([
      [{ kind: 'enchant', text: 'One' }],
      [{ kind: 'implicit', text: 'Two' }, { kind: 'implicit', text: 'Five' }],
      [
        { kind: 'fractured', text: 'Three' }, { kind: 'crafted', text: 'Four' },
        { kind: 'explicit', text: '[unknown] Six' }, { kind: 'explicit', text: 'Seven [keyword|name] here' },
        { kind: 'crafted', text: 'Eight' }, { kind: 'crafted', text: '[keyword] Nine' },
      ],
    ])
    expect(data.statuses).toEqual([{ kind: 'corrupted', text: 'Corrupted' }])
    expect(present({ ...item, modifiers: ['[corrupted]'] }).statuses).toEqual(data.statuses)
  })

  it('respects structured flags over inline tags and keeps legacy split mods when metadata is missing', () => {
    const saved = { ...item, craftedMods: ['Crafted'], fracturedMods: ['Fractured'], implicitMods: ['Implicit'] }
    const raw = { implicitMods: [], explicitMods: [{ description: '[crafted] Marked', flags: { fractured: true } }] }
    expect(present(saved, raw).sections).toEqual([
      [{ text: 'Implicit', kind: 'implicit' }],
      [
        { text: 'Fractured', kind: 'fractured' },
        { text: 'Marked', kind: 'fractured' },
        { text: 'Crafted', kind: 'crafted' },
      ],
    ])
  })

  it('labels veiled mods, keeps separate special sections and does not repeat an unnamed base', () => {
    const data = present({ ...item, name: '', veiled: true, veiledMods: ['Prefix01', 'Suffix03'] },
      { scourgeMods: ['scourged'], crucibleMods: ['allocated'] })
    expect(data).toMatchObject({
      rarity: 'rare', title: item.typeLine, baseLine: null, statuses: [],
      sections: [
        [{ kind: 'scourge', text: 'scourged' }],
        [{ kind: 'veiled', text: 'Veiled Prefix' }, { kind: 'veiled', text: 'Veiled Suffix' }],
        [{ kind: 'crucible', text: 'allocated' }],
      ],
    })
    expect(present({ ...item, frameType: null }, { frameTypeId: 'Unique' }).rarity).toBe('unique')
  })
})
