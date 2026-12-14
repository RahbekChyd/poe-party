import { describe, expect, it } from 'vitest'
import { mapPoe2ItemDetails } from '../../supabase/functions/_shared/poe2-character-profile'
import type { CharacterProfileItem } from './character-profile'
import { buildItemPresentation as present, indexItems } from './item-presentation'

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
  it('leaves PoE2-specific annotations and socket metadata out of the PoE1 formatter', () => {
    const data = present({ ...item, explicitMods: ['[Rune] First', '[Sanctified] Second'] }, {
      gemSockets: ['W'], utilityMods: ['Other'], sanctified: true,
    })
    expect(data.sections.flat().map(line => line.text)).toEqual(['[Rune] First', '[Sanctified] Second'])
    expect(data.sockets).toEqual([])
    expect(data.statuses).toEqual([])
  })

  it('only uses metadata from the matching item in the selected snapshot', () => {
    const raw = { id: 'shield', properties: [{ name: 'Energy Shield', values: [['77', 1]] }] }
    const current = indexItems({ items: [raw], equipment: [item], jewels: [null, { id: 'jewel' }] })
    const previous = indexItems({ items: [{ ...raw, id: 'another-shield' }] })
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

describe('PoE2 item presentation', () => {
  const raw = {
    id: 'shield', frameTypeId: 'Unique', mutated: true, desecrated: true, sanctified: true,
    properties: [{ name: 'Armour', values: [['124', 1]] }],
    requirements: [{ name: 'Str', values: [['40', 2]] }],
    grantedSkills: [{ name: 'Grants Level {0} Skill: Raise Shield', values: [['15', 1]], displayMode: 3 }],
    sockets: ['rune', null, 'soulcore', 'wildtalisman', 'emerald'].map(item => ({ item })),
    socketedItems: [
      { typeLine: 'Soul Core', socket: 2, socketedIcon: '/core' },
      { typeLine: 'Storm Rune', socket: 0 },
      { typeLine: 'Wild Talisman', socket: 3 },
      { typeLine: 'Emerald', socket: 4 },
    ],
    runeMods: ['Adds lightning damage'], bondedMods: ['+1 to Strength'],
    implicitMods: [{ description: 'Unusual implicit', flags: { mutated: true } }],
    explicitMods: [
      { description: 'Life', flags: { fractured: true } }, 'Intelligence',
      { description: 'First\nSecond', flags: { desecrated: true } },
      { description: '[mutated] Dexterity', flags: { crafted: true } },
    ],
  }

  it('renders the same details from sync and a matching raw item with older merged effects', () => {
    const current = present({ ...item, ...mapPoe2ItemDetails(raw) }, undefined, 'poe2')
    const historical = present({
      ...item, enchantMods: [...raw.runeMods, ...raw.bondedMods],
      fracturedMods: ['Life'], craftedMods: ['[mutated] Dexterity'],
    }, indexItems({ equipment: [raw] }).get('shield'), 'poe2')
    expect(historical).toEqual(current)
    expect(current.rarity).toBe('unique')
    expect(current.properties[0][1].color).toBe('augmented')
    expect(current.requirements[1].color).toBe('unmet')
    expect(current.grantedSkills[0].map(part => part.text).join('')).toBe('Grants Level 15 Skill: Raise Shield')
    expect(current.sections.map(lines => lines.map(line => line.kind))).toEqual([
      ['rune'], ['bonded'], ['mutated', 'fractured', 'explicit', 'crafted'], ['desecrated', 'desecrated'],
    ])
    expect(current.statuses).toEqual([{ kind: 'sanctified', text: 'Sanctified' }])
    expect(current.sockets.map(row => [row.position, row.item?.typeLine])).toEqual([
      [0, 'Storm Rune'], [1, undefined], [2, 'Soul Core'], [3, 'Wild Talisman'], [4, 'Emerald'],
    ])
    expect(current.sockets[2].item?.icon).toBe('/core')
  })

  it('recovers skills and jewels by ID only within the selected snapshot', () => {
    const selected = indexItems({
      skills: [{
        id: 'skill', gemSockets: ['W', 'W', 'W'],
        weaponRequirements: [{ name: 'Bow', values: [] }],
        supportGemRequirements: [{ name: 'Dex', values: [['25', 0]], displayMode: 1 }],
        socketedItems: [
          { typeLine: 'Tempo', socket: 2, properties: [{ name: 'Level', values: [['19 (Max)', 0]] }] },
          { typeLine: 'Blind', socket: 0, properties: [{ name: 'Quality', values: [['+10%', 1]] }] },
        ],
      }],
      jewels: [{ id: 'jewel', corrupted: true, explicitMods: ['[mutated] More speed'] }],
    })
    const skill = present({ ...item, slot: 'Skill', id: 'skill' }, selected.get('skill'), 'poe2')
    expect(skill.rarity).toBe('gem')
    expect(skill.weaponRequirements[0].map(part => part.text).join('')).toBe('Requires Bow')
    expect(skill.supportGemRequirements[0].map(part => part.text).join('')).toBe('Support requirements: 25 Dex')
    expect(skill.sockets).toMatchObject([
      { item: { typeLine: 'Blind', quality: '+10%', icon: null } },
      { item: null },
      { item: { typeLine: 'Tempo', level: 19 } },
    ])
    expect(present({ ...item, id: 'jewel' }, selected.get('jewel'), 'poe2')).toMatchObject({
      statuses: [{ kind: 'corrupted' }], sections: [[{ text: 'More speed', kind: 'mutated' }]],
    })
    expect(indexItems({ skills: [{ typeLine: 'Same skill' }], jewels: [{}] }).size).toBe(0)
  })

  it('retains the available order and empty count without guessing positions or modifier origins', () => {
    const legacy = present({
      ...item, enchantMods: ['Damage'], desecrated: true, mutated: true, explicitMods: ['Life'],
      sockets: Array.from({ length: 4 }, () => ({ group: 0, color: 'W' })),
      socketedItems: mapPoe2ItemDetails({ socketedItems: [
        { typeLine: 'Tempo' }, { typeLine: 'Focus' }, { typeLine: 'Blind', socket: 1 },
      ] }).socketedItems,
    }, undefined, 'poe2')
    expect(legacy.sockets.map(row => [row.position, row.item?.typeLine])).toEqual([
      [1, 'Blind'], [null, 'Tempo'], [null, 'Focus'], [null, undefined],
    ])
    expect(legacy.sections).toEqual([[{ kind: 'combined', text: 'Damage' }], [{ kind: 'explicit', text: 'Life' }]])
    expect(legacy.statuses.map(line => line.kind)).toEqual(['mutated', 'desecrated'])
  })

  it('recognizes annotated effects without stripping keywords or repeating statuses', () => {
    const result = present({ ...item, modifiers: [
      '[rune] First', 'Second [bonded]', '{desecrated} Third', '[Sanctified]', 'Sanctified',
      '[Corrupted] Fourth [mutated]', '[Fire|Fire Damage] while active', 'Fifth (enchanted)',
    ] }, undefined, 'poe2')
    expect(result.sections.flat()).toEqual([
      { kind: 'enchant', text: 'Fifth' }, { kind: 'rune', text: 'First' },
      { kind: 'bonded', text: 'Second' }, { kind: 'mutated', text: 'Fourth' },
      { kind: 'unclassified', text: '[Fire|Fire Damage] while active' },
      { kind: 'desecrated', text: 'Third' },
    ])
    expect(result.statuses.map(line => line.kind)).toEqual(['sanctified', 'corrupted'])
  })

  it('retains utility modifiers together with flask or charm affixes', () => {
    const result = present({ ...item, slot: 'Flask 1', utilityMods: ['Recovers Life'],
      explicitMods: ['Increased Charges'], modifiers: ['Increased Charges'] }, undefined, 'poe2')
    expect(result.sections).toEqual([
      [{ kind: 'utility', text: 'Recovers Life' }], [{ kind: 'explicit', text: 'Increased Charges' }],
    ])
  })
})
