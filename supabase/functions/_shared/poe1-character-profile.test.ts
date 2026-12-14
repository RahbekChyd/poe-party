import { deepStrictEqual, doesNotMatch } from 'node:assert/strict'
import { getPoe1ExtraSlot, mapPoe1ItemDetails, mapPoe1SocketedItems, mapPoe1Sockets, readPoe1AlternateAscendancy } from './poe1-character-profile.ts'

Deno.test('PoE1 Bloodline keeps only a scalar from modern or historical passives', () => {
  for (const [value, expected] of [[' Oshabi ', 'Oshabi'], [21, '21'], [0, null], [{ note: 'private' }, null]]) {
    const passives = { alternate_ascendancy: value, account: 'private' }
    deepStrictEqual(readPoe1AlternateAscendancy({ passives }), expected)
    deepStrictEqual(readPoe1AlternateAscendancy({ passive_tree: { passives } }), expected)
  }
})

Deno.test('PoE1 distinguishes equipped flask positions, other extra slots and inventory', () => {
  deepStrictEqual([0, 4, undefined, -1, 5].map(x => getPoe1ExtraSlot('Flask', x)),
    ['Flask 1', 'Flask 5', 'Flask', 'Flask', 'Flask'])
  deepStrictEqual(['Ring3', 'BrequelGrafts2', 'VisceraArm', 'MainInventory', 'Stash'].map(slot => getPoe1ExtraSlot(slot)),
    ['Ring3', 'BrequelGrafts2', 'VisceraArm', null, null])
})

Deno.test('PoE1 retains all property rows, value colors, requirements and extra display fields', () => {
  const property = { name: 'Recovers {0} over {1}', values: [['20 Life', 1], ['2 seconds', 0]], displayMode: 3 }
  const item = mapPoe1ItemDetails({
    properties: [...Array.from({ length: 5 }, (_, i) => ({ name: String(i) })), property, { displayMode: 4 }],
    requirements: Array.from({ length: 5 }, () => ({ name: 'Str', values: [['85', 0]], displayMode: 1, suffix: '(gem)' })),
    notableProperties: [property],
    additionalProperties: [{ name: 'Progress', values: [['2/5', 0]], displayMode: 2, progress: 0.4 }],
    builtInSupport: 'Supported by Level 1 Fixture',
    utilityMods: ['Adds armour'], scourgeMods: ['Less damage'], crucibleMods: ['Faster casting'],
  })
  deepStrictEqual(item.properties[5], {
    name: property.name, values: ['20 Life', '2 seconds'], valueColors: [1, 0], displayMode: 3,
  })
  deepStrictEqual(item.properties[6].displayMode, 4)
  deepStrictEqual(item.requirements[4].suffix, '(gem)')
  deepStrictEqual(item.notableProperties?.[0], item.properties[5])
  deepStrictEqual(item.additionalProperties?.[0].progress, 0.4)
  deepStrictEqual(item.builtInSupport, 'Supported by Level 1 Fixture')
  deepStrictEqual([item.utilityMods, item.scourgeMods, item.crucibleMods], [['Adds armour'], ['Less damage'], ['Faster casting']])
})

Deno.test('PoE1 preserves flagged mod order without repeating legacy affixes for the optimizer', () => {
  const item = mapPoe1ItemDetails({
    implicitMods: [{ description: 'Implicit', flags: { vestigial: true, mutated: true } }],
    explicitMods: [
      { description: 'Crafted\n\nSecond line', flags: { crafted: true } },
      'Original',
      { description: 'Fracture', flags: { fractured: true } },
      { description: 'Changed', flags: { rareonly: true, mutated: true } },
    ],
    craftedMods: ['Crafted', 'Crafted'], fracturedMods: ['Fracture', 'Legacy'], mutatedMods: ['Foulborn'],
  })
  deepStrictEqual(item.implicitModFlags, [{ vestigial: true, mutated: true }])
  deepStrictEqual(item.explicitMods, ['Crafted', 'Second line', 'Original', 'Fracture', 'Changed'])
  deepStrictEqual(item.explicitModFlags, [
    { crafted: true }, { crafted: true }, {}, { fractured: true }, { rareonly: true, mutated: true },
  ])
  deepStrictEqual(item.craftedMods, ['Crafted'])
  deepStrictEqual(item.fracturedMods, ['Legacy'])
  deepStrictEqual(item.mutatedMods, ['Foulborn'])
})

Deno.test('PoE1 normalizes item states and combines modern and legacy influences once', () => {
  const item = mapPoe1ItemDetails({
    isRelic: true, split: true, duplicated: true, mutated: true, vestigial: true, doubleCorrupted: true,
    elder: true, shaper: true, searing: true, tangled: true, influences: { elder: true, shaper: true, hunter: true },
  })
  deepStrictEqual(item.influences, ['elder', 'hunter', 'searing', 'shaper', 'tangled'])
  deepStrictEqual([item.isRelic, item.split, item.mirrored, item.mutated, item.vestigial, item.doubleCorrupted],
    [true, true, true, true, true, true])
})

Deno.test('PoE1 preserves link groups, real positions and gem order including hybrid and Abyss details', () => {
  const sockets = mapPoe1Sockets([
    { group: 0, attr: 'G' }, { group: 0, attr: 'D' }, { group: 0, attr: 'I', sColour: 'R' }, { group: 1, attr: 'A' },
  ])
  deepStrictEqual(sockets.map(s => [s.group, s.color]), [[0, 'W'], [0, 'G'], [0, 'R'], [1, 'A']])
  const occupants = mapPoe1SocketedItems([
    { id: 'z', socket: 2, typeLine: 'Vaal Fixture', baseType: 'Fixture', corrupted: true, colour: 'S',
      properties: [{ name: 'Level', values: [['20 (Max)', 0]] }, { name: 'Quality', values: [['+21%', 1]] }],
      hybrid: { baseTypeName: 'Fixture', isVaalGem: true }, builtInSupport: 'Supported by Level 1 Fixture' },
    { id: 'a', socket: 0, typeLine: 'Linked Support', support: true },
    { id: 'b', socket: 3, abyssJewel: true, implicitMods: ['Implicit'], explicitMods: [{ description: '+10 Life' }] },
    { typeLine: 'Unknown position' },
  ])
  deepStrictEqual(occupants.map(g => g.socket), [2, 0, 3, undefined])
  deepStrictEqual(occupants[0], {
    id: 'z', socket: 2, name: '', typeLine: 'Vaal Fixture', icon: null, level: 20, quality: '+21%',
    support: false, abyssJewel: false, corrupted: true, colour: 'S', hybrid: { baseTypeName: 'Fixture', isVaalGem: true },
    builtInSupport: 'Supported by Level 1 Fixture',
  })
  deepStrictEqual(occupants[1].support, true)
  deepStrictEqual(occupants[2].modifiers, ['Implicit', '+10 Life'])
})

Deno.test('PoE1 allows only display fields in nested properties, gems, jewel effects and mod flags', () => {
  const hidden = { note: 'private-note', extended: { hidden: 'private-data' }, private: true }
  const property = { ...hidden, name: 'Level', values: [['17', 0, hidden], [hidden, 2]], suffix: hidden }
  const item = mapPoe1ItemDetails({
    ...hidden, frameTypeId: hidden, builtInSupport: hidden,
    influences: hidden, properties: [property], requirements: [property], additionalProperties: [property],
    sockets: [{ ...hidden, attr: hidden, sColour: hidden }],
    socketedItems: [
      { ...hidden, typeLine: 'Support', properties: [property], socket: hidden, explicitMods: ['private-gem'],
        socketedItems: [hidden], hybrid: { baseTypeName: 'Test', ...hidden }, builtInSupport: hidden },
      { ...hidden, abyssJewel: true, explicitMods: [{ description: 'Jewel effect', ...hidden }] },
    ],
    explicitMods: [{ description: 'Implicit', flags: { ...hidden, crafted: hidden, mutated: true } }],
  })
  doesNotMatch(JSON.stringify(item), /private/)
  deepStrictEqual(item.socketedItems[0].level, 17)
  deepStrictEqual(item.socketedItems[1].modifiers, ['Jewel effect'])
  deepStrictEqual(item.explicitModFlags, [{ mutated: true }])
})
