import { describe, expect, it } from 'vitest'
import { mapPoe1ItemDetails } from '../../supabase/functions/_shared/poe1-character-profile'
import { mapPoe2ItemDetails } from '../../supabase/functions/_shared/poe2-character-profile'
import type { CharacterProfileItem } from './character-profile'
import { buildItemPresentation as present, indexItems, matchIdlessSkill, recoverPoe1Equipment } from './item-presentation'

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
      gemSockets: ['W'], runeMods: ['Other'], sanctified: true,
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

  it('recovers only equipped flasks from old inventory rows with a matching ID and slot', () => {
    const index = indexItems({ equipment: [
      { id: 'flask', inventoryId: 'Flask', x: 2 },
      { id: 'other', inventoryId: 'MainInventory', x: 1 },
    ] })
    const flask = { ...item, id: 'flask', slot: 'Flask' }
    const inventory = [flask, { ...flask, id: 'other' }, { ...flask, id: 'missing' }, { ...flask, slot: 'MainInventory' }]
    expect(recoverPoe1Equipment([item], inventory, index)).toEqual([item, { ...flask, slot: 'Flask 3' }])
    expect(recoverPoe1Equipment([flask], inventory, index)).toEqual([flask])
    expect(recoverPoe1Equipment([], inventory, new Map())).toEqual([])
  })

  it('preserves actual gem positions, imbued supports and max levels across raw and projected items', () => {
    const raw = {
      sockets: [{ group: 0, attr: 'G' }, { group: 0, sColour: 'G' }, { group: 1, attr: 'A' }],
      socketedItems: [
        { socket: 2, typeLine: 'Eye', abyssJewel: true, explicitMods: ['Life'] },
        { socket: 0, typeLine: 'Vaal Clarity', corrupted: true, hybrid: { baseTypeName: 'Clarity', isVaalGem: true },
          builtInSupport: 'Supported by Level 1 [SupportExample|Example]',
          properties: [{ name: 'Level', values: [['20 (Max)', 0]] }, { name: 'Quality', values: [['+20%', 1]] }] },
      ],
    }
    const data = present({ ...item, ...mapPoe1ItemDetails(raw) })
    expect(data).toEqual(present({ ...item, properties: [] }, raw))
    expect(data.socketLayout.map(s => s.color)).toEqual(['W', 'G', 'A'])
    expect(data.sockets.map(s => s.item?.typeLine)).toEqual(['Vaal Clarity', undefined, 'Eye'])
    expect(data.sockets[0].item).toMatchObject({
      level: 20, quality: '+20%', corrupted: true, builtInSupport: 'Supported by Level 1 Example',
    })
    expect(data.sockets[2].item?.modifiers).toEqual(['Life'])
    const missing = present({ ...item, ...mapPoe1ItemDetails({
      ...raw, socketedItems: [{ typeLine: 'Awakened Support' }, { typeLine: 'Skill of Testing' }],
    }) })
    expect(missing.sockets.map(s => s.position)).toEqual([null, null, null])
    expect(missing.sockets.map(s => s.item?.typeLine)).toEqual(['Awakened Support', 'Skill of Testing', undefined])
  })

  it('keeps utility and allocated legacy effects with their affixes, templates and properties', () => {
    const raw = {
      properties: [{ name: 'Consumes {0} of {1} Charges on use', values: [['20', 1], ['60', 0]], displayMode: 3 }],
      additionalProperties: [
        { name: 'Quality (Attribute Modifiers)', values: [['+20%', 1]] }, { displayMode: 4 },
        { name: 'Experience', values: [['20/100', 0]], displayMode: 2, progress: 0.2 },
      ],
      requirements: [{ name: 'Level', values: [['65', 0]], suffix: '(gem)' }],
      utilityMods: ['Onslaught'], explicitMods: ['Charges'], scourgeMods: ['Other'], crucibleMods: ['Passive'],
    }
    const current = present({ ...item, ...mapPoe1ItemDetails(raw) })
    expect(current).toEqual(present(item, raw))
    expect(current.sections.flat().map(m => m.kind)).toEqual(['utility', 'scourge', 'explicit', 'crucible'])
    expect(current.properties.slice(0, 3).map(parts => parts.map(p => p.text).join(''))).toEqual([
      'Consumes 20 of 60 Charges on use', 'Quality (Attribute Modifiers): +20%', '',
    ])
    expect(current.properties[3]).toMatchObject([{ text: 'Experience', progress: 0.2 }, { text: '20/100' }])
    expect(current.requirements.map(p => p.text).join('')).toBe('Requires Level\u00a065 (gem)')
  })

  it('matches modern and legacy affix copies just once while retaining state and influence data', () => {
    const raw = {
      implicitMods: [{ description: 'First\nSecond', flags: { vestigial: true } }],
      explicitMods: [
        { description: 'Changed', flags: { mutated: true } },
        { description: 'Crafted', flags: { crafted: true } },
      ],
      mutatedMods: ['Changed', 'Mana per level'], craftedMods: ['Crafted', 'Crafted'],
      searing: true, tangled: true, influences: { searing: true }, split: true, duplicated: true,
      doubleCorrupted: true, vestigial: true, mutated: true, isRelic: true,
    }
    const current = present({ ...item, ...mapPoe1ItemDetails(raw) })
    expect(current).toEqual(present({ ...item, properties: [] }, raw))
    expect(current.sections.flat().map(m => [m.kind, m.text])).toEqual([
      ['vestigial', 'First'], ['vestigial', 'Second'], ['mutated', 'Changed'], ['crafted', 'Crafted'],
      ['mutated', 'Mana per level'], ['crafted', 'Crafted'],
    ])
    expect(current.rarity).toBe('relic')
    expect(current.statuses.map(s => s.text)).toEqual(['Searing Exarch · Eater of Worlds', 'Split', 'Mirrored', 'Double Corrupted'])
  })

  it('retains cluster enchants and timeless jewel seeds with radius and limits', () => {
    const cluster = present({ ...item, slot: 'Jewel', enchantMods: [
      'Adds 8 Passive Skills', '2 Added Passive Skills are Jewel Sockets',
    ], explicitMods: ['1 Added Passive Skill is a Notable'] })
    expect(cluster.sections.map(section => section.length)).toEqual([2, 1])
    const timeless = present({ ...item, slot: 'Jewel', properties: [
      { name: 'Limited to', values: ['1'] }, { name: 'Radius', values: ['Large'] },
    ], explicitMods: ['Commanded leadership over 12345 warriors'] })
    expect(timeless.properties).toHaveLength(2)
    expect(timeless.sections[0][0].text).toContain('12345')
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

  it('classifies annotations before resolving keyword links and does not repeat statuses', () => {
    const result = present({ ...item, modifiers: [
      '[rune] First', 'Second [bonded]', '{desecrated} Third', '[Sanctified]', 'Sanctified',
      '[Corrupted] Fourth [mutated]', '[Fire|Fire Damage] while active', 'Fifth (enchanted)',
    ] }, undefined, 'poe2')
    expect(result.sections.flat()).toEqual([
      { kind: 'enchant', text: 'Fifth' }, { kind: 'rune', text: 'First' },
      { kind: 'bonded', text: 'Second' }, { kind: 'mutated', text: 'Fourth' },
      { kind: 'unclassified', text: 'Fire Damage while active' },
      { kind: 'desecrated', text: 'Third' },
    ])
    expect(result.statuses.map(line => line.kind)).toEqual(['sanctified', 'corrupted'])
  })

  it('renders keyword links before formatting attributes, property templates and skill requirements', () => {
    const linked = {
      properties: [
        { name: '[Bow]', values: [] },
        { name: '[Critical|Critical Hit] Chance', values: [['5.00%', 1]] },
        { name: 'Adds {0} [Cold|Cold] Damage', values: [['28-36', 5]], displayMode: 3 },
      ],
      requirements: [{ name: 'Level', values: [['61', 0]] }, { name: '[Dexterity|Dex]', values: [['75', 0]] }],
      grantedSkills: [{ name: 'Grants Skill', values: [['[MarkSkill|Sniper’s Mark]', 0]] }],
      weaponRequirements: [{ name: 'Weapon', values: [['[Bow]', 0]] }],
      supportGemRequirements: [{ name: '[Dexterity|Dex]', values: [['15', 2]], displayMode: 1 }],
      socketedItems: [{ typeLine: '[Skill|Tempo]', properties: [{ name: '[Quality]', values: [['+10%', 1]] }] }],
    }
    const bow = { ...item, name: '', typeLine: '[Bow]' }
    const result = present(bow, linked, 'poe2')
    expect(result).toEqual(present({ ...bow, ...mapPoe2ItemDetails(linked) }, undefined, 'poe2'))
    expect(result.title).toBe('Bow')
    expect(result.baseLine).toBeNull()
    expect(result.properties.map(row => row.map(part => part.text).join(''))).toEqual([
      'Bow', 'Critical Hit Chance: 5.00%', 'Adds 28-36 Cold Damage',
    ])
    expect(result.properties[2][1].color).toBe('cold')
    expect(result.requirements.map(p => p.text).join('')).toBe('Requires Level\u00a061, 75\u00a0Dex')
    expect(result.grantedSkills[0][1].text).toBe('Sniper’s Mark')
    expect(result.weaponRequirements[0][1].text).toBe('Bow')
    expect(result.supportGemRequirements[0].map(p => p.text).join('')).toBe('Support requirements: 15 Dex')
    expect(result.sockets[0].item).toMatchObject({ typeLine: 'Tempo', quality: '+10%' })
  })

  it('separates embedded Bonded lines and preserves repeated effects, flags and partial markup', () => {
    const result = present({
      ...item,
      runeMods: [
        '[Gain] 5% of Damage as Extra Damage of all [ElementalDamage|Elements]',
        '[ShamanOnlyMods|Bonded]: +40 to maximum Life\n[ShamanOnlyMods|Bonded]: +40 to maximum Life',
      ],
      bondedMods: ['+40 to maximum Life', '[Bonded]: +40 to maximum Mana'],
      explicitMods: ['[Mark|Mark] Skills have +1 to [Limit]', 'Gain [Deflect|Deflection Rating] equal to 19% of [Evasion|Evasion Rating]'],
      explicitModFlags: [{ fractured: true }, { desecrated: true }],
      utilityMods: ['[Unfinished', 'Gain [Charges|Charge] [missing|]', '[1-3] [Charges]'],
    }, undefined, 'poe2')
    expect(result.sections).toEqual([
      [{ kind: 'rune', text: 'Gain 5% of Damage as Extra Damage of all Elements' }],
      [
        { kind: 'bonded', text: '+40 to maximum Life' }, { kind: 'bonded', text: '+40 to maximum Life' },
        { kind: 'bonded', text: '+40 to maximum Mana' },
      ],
      [
        { kind: 'utility', text: '[Unfinished' }, { kind: 'utility', text: 'Gain Charge [missing|]' },
        { kind: 'utility', text: '[1-3] Charges' },
      ],
      [{ kind: 'fractured', text: 'Mark Skills have +1 to Limit' }],
      [{ kind: 'desecrated', text: 'Gain Deflection Rating equal to 19% of Evasion Rating' }],
    ])
    const legacy = present({ ...item, enchantMods: [
      'Bow [Attack|Attacks] fire an additional Arrow', '[ShamanOnlyMods|Bonded]: 20% increased [Projectile] Speed',
    ] }, undefined, 'poe2')
    expect(legacy.sections).toEqual([
      [{ kind: 'combined', text: 'Bow Attacks fire an additional Arrow' }],
      [{ kind: 'bonded', text: '20% increased Projectile Speed' }],
    ])
  })

  it('keeps repeated legacy desecrated lines and counts each structured copy once', () => {
    const raw = {
      explicitMods: [{ description: 'Gain [Life]', flags: { desecrated: true } }],
      desecratedMods: ['Gain Life\nGain Life', 'Gain [Mana]'],
      desecrated: true, doubleCorrupted: true, corrupted: true,
    }
    const data = present({ ...item, ...mapPoe2ItemDetails(raw) }, undefined, 'poe2')
    expect(data).toEqual(present({ ...item, properties: [] }, raw, 'poe2'))
    expect(data.sections).toEqual([['Gain Life', 'Gain Life', 'Gain Mana'].map(text => ({ kind: 'desecrated', text }))])
    expect(data.statuses).toEqual([{ kind: 'corrupted', text: 'Double Corrupted' }])
    expect(present(item, raw).statuses).toEqual([{ kind: 'corrupted', text: 'Double Corrupted' }])
  })

  it('keeps linked words in conditions and style-wrapped property templates', () => {
    const data = present({
      ...item, properties: [{ name: '<underline>{{0} [Spirit]} reserved', values: ['20'] }],
      explicitMods: ['[Rune]-only sockets', 'Gain [Life] while [Corrupted]', 'Grants <i>{[Skill|Frost Bolt]}'],
    }, undefined, 'poe2')
    expect(data.properties[0].map(p => p.text).join('')).toBe('20 Spirit reserved')
    expect(data.sections.flat().map(p => p.text)).toEqual([
      'Rune-only sockets', 'Gain Life while Corrupted', 'Grants Frost Bolt',
    ])
    expect(data.statuses).toEqual([])
  })

  it('matches only unique id-less skills with identical saved properties, icons and supports', () => {
    const raw = {
      typeLine: 'Aura', icon: 'icon', properties: [{ name: 'Level', values: [['13', 1]] }],
      socketedItems: [{ typeLine: 'Tempo' }, { typeLine: 'Focus' }],
    }
    const saved = { ...item, ...raw, ...mapPoe2ItemDetails(raw, true), slot: 'Skill', id: null }
    saved.socketedItems.reverse()
    expect(matchIdlessSkill(saved, [raw, { ...raw, id: 'other' }])).toBe(raw)
    expect(matchIdlessSkill(saved, [raw, { ...raw, secDescrText: 'Other' }])).toBeUndefined()
    expect(matchIdlessSkill(saved, [{ ...raw, icon: 'other' }, { ...raw, socketedItems: [] }])).toBeUndefined()
    expect(matchIdlessSkill({ ...saved, properties: [] }, [raw])).toBeUndefined()
    expect(matchIdlessSkill({ ...saved, slot: 'Weapon' }, [raw])).toBeUndefined()
    expect(matchIdlessSkill({ ...saved, id: 'missing' }, [raw])).toBeUndefined()
    expect(matchIdlessSkill(saved, undefined)).toBeUndefined()
  })

  it('keeps support requirements with their socket and renders all nonempty skill pages in order', () => {
    const raw = {
      secDescrText: 'Grant <underline>{[Buff|a buff]}',
      gemTabs: [{ name: 'Aura', pages: [{}, { stats: ['Grants [Life]'] }, {
        skillName: 'Burst', properties: [{ name: 'Cost', values: [['3 [Mana]', 1]] }], stats: ['[Blind]'],
      }] }],
      requirements: [{ name: 'Level', values: [['42', 0]], suffix: '(gem)' }],
      weaponRequirements: ['[Bow]', '[Crossbow]'].map(v => ({ name: '', values: [[v, 0]] })),
      gemSockets: ['W', 'W'], socketedItems: [{
        typeLine: 'Tempo', socket: 1, requirements: [{ name: 'Level', values: [['12', 0]] }],
        supportGemRequirements: [{ name: '+5 [Dexterity|Dex]', values: [['(5)', 0]] }],
      }],
    }
    const skill = { ...item, slot: 'Skill', properties: [], itemLevel: 0 }
    const data = present({ ...skill, ...mapPoe2ItemDetails(raw, true) }, undefined, 'poe2')
    expect(data).toEqual(present(skill, raw, 'poe2'))
    expect(data.skillDescription).toBe('Grant a buff')
    expect(data.skillPages.map(p => [p.name, p.stats])).toEqual([['Aura', ['Grants Life']], ['Burst', ['Blind']]])
    expect(data.skillPages[1].properties[0][1].text).toBe('3 Mana')
    expect(data.statuses).toEqual([])
    expect(data.requirements.map(p => p.text).join('')).toBe('Requires Level\u00a042 (gem)')
    expect(data.weaponRequirements[0].map(p => p.text).join('')).toBe('Requires Bow or Crossbow')
    expect(data.sockets[0].item).toBeNull()
    expect(data.sockets[1].requirements?.[0].map(p => p.text).join('')).toBe('Requires Level\u00a012, +5 Dex\u00a0(5)')
  })

  it('skips malformed saved pages and retains readable stats', () => {
    const skillPages = JSON.parse('[null,{"name":{}},{"properties":true,"stats":[null,"[Stun]"]}]')
    const data = present({ ...item, slot: 'Skill', skillPages }, undefined, 'poe2')
    expect(data.skillPages).toEqual([{ name: '', properties: [], stats: ['Stun'] }])
  })

  it('retains utility modifiers together with flask or charm affixes', () => {
    const result = present({ ...item, slot: 'Flask 1', utilityMods: ['Recovers Life'],
      explicitMods: ['Increased Charges'], modifiers: ['Increased Charges'] }, undefined, 'poe2')
    expect(result.sections).toEqual([
      [{ kind: 'utility', text: 'Recovers Life' }], [{ kind: 'explicit', text: 'Increased Charges' }],
    ])
  })
})
