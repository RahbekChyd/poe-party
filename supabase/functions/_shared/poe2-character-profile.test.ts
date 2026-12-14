import { deepStrictEqual, doesNotMatch } from 'node:assert/strict'
import { getPoe2EquipmentSlot, mapPoe2ItemDetails } from './poe2-character-profile.ts'

Deno.test('PoE2 keeps both flasks, charms, and chakra slots distinct', () => {
  deepStrictEqual([0, 1, 2, 3].map((x) => getPoe2EquipmentSlot('Flask', x)), [
    'Flask 1', 'Flask 2', 'Charm 1', 'Charm 2',
  ])
  deepStrictEqual(getPoe2EquipmentSlot('Chakra', 1), 'Chakra 2')
  deepStrictEqual(getPoe2EquipmentSlot('Weapon2', undefined), 'Weapon2')
  deepStrictEqual(getPoe2EquipmentSlot(undefined, undefined), null)
})

Deno.test('PoE2 keeps socket positions, source order, empty slots and separate socket effects', () => {
  const item = mapPoe2ItemDetails({
    sockets: [
      { group: 0, type: 'rune', item: 'rune' },
      { group: 0, type: 'rune' },
      { group: 0, type: 'rune', item: 'soulcore' },
      { group: 0, type: 'rune', item: 'primaltalisman' },
      { group: 0, type: 'jewel', item: 'emerald' },
    ],
    socketedItems: [
      { id: 'z', typeLine: 'Storm Rune', socket: 0, socketedIcon: '/storm-in', icon: '/storm' },
      { id: 'b', typeLine: 'Soul Core', socket: 2, icon: '/core' },
      { id: 'c', typeLine: 'Primal Talisman', socket: 3 },
      { id: 'a', typeLine: 'Emerald', socket: 4 },
    ],
    runeMods: ['Adds lightning damage'],
    bondedMods: ['+5 to Dexterity'],
    enchantMods: ['+1 to Level'],
  })
  deepStrictEqual(item.sockets.length, 5)
  deepStrictEqual(item.sockets[2], { group: 0, color: null, type: 'rune', item: 'soulcore' })
  deepStrictEqual(item.socketedItems.map(s => [s.typeLine, s.socket, s.icon]), [
    ['Storm Rune', 0, '/storm-in'], ['Soul Core', 2, '/core'], ['Primal Talisman', 3, null], ['Emerald', 4, null],
  ])
  deepStrictEqual(item.runeMods, ['Adds lightning damage'])
  deepStrictEqual(item.bondedMods, ['+5 to Dexterity'])
  deepStrictEqual(item.enchantMods, ['+1 to Level'])
})

Deno.test('PoE2 skills preserve capacity and available support details without guessing positions', () => {
  const skill = mapPoe2ItemDetails({
    frameTypeId: 'Gem',
    gemSockets: ['W', 'W', 'W', 'W'],
    socketedItems: [
      { support: true, typeLine: 'Tempo', socket: 2, properties: [
        { name: 'Level', values: [['20 (Max)', 0]] }, { name: 'Quality', values: [['+10%', 1]] },
      ] },
      { support: true, typeLine: 'Focus', socket: -1, properties: [
        { name: '[GemLevel|Level]', values: [['17', 0]] }, { name: '[Quality]', values: [['+15%', 1]] },
      ] },
      { support: true, typeLine: 'Fire' },
    ],
    weaponRequirements: [{ name: 'Bow', values: [] }],
    supportGemRequirements: [{ name: 'Dex', values: [['20', 2]], displayMode: 1 }],
    grantedSkills: [{ name: 'Grants Level {0} Skill', values: [['18', 1]], displayMode: 3 }],
  }, true)
  deepStrictEqual(skill.sockets.length, 4)
  deepStrictEqual(skill.socketedItems.map(s => [s.socket, s.level, s.quality]), [
    [2, 20, '+10%'], [undefined, 17, '+15%'], [undefined, null, null],
  ])
  deepStrictEqual(skill.weaponRequirements[0].name, 'Bow')
  deepStrictEqual(skill.supportGemRequirements[0], { name: 'Dex', values: ['20'], valueColors: [2], displayMode: 1 })
  deepStrictEqual(skill.grantedSkills[0].displayMode, 3)
})

Deno.test('PoE2 equipment omits only unpositioned granted-skill copies with a matching grant', () => {
  const raw = {
    grantedSkills: [{ name: 'Grants Skill', values: [['Level 7 Frost Wave', 25]] }],
    socketedItems: [
      { typeLine: 'Frost Wave', support: false, frameTypeId: 'Gem' },
      { typeLine: 'Frost Wave', socket: 0 },
      { typeLine: 'Frost Wave', support: true },
      { typeLine: 'Frost Wave', id: 'real-item' },
      { typeLine: 'Wave' },
      { typeLine: 'Storm Rune', requirements: [{ name: 'Level', values: [['44', 0]] }] },
    ],
  }
  const item = mapPoe2ItemDetails(raw)
  deepStrictEqual(item.socketedItems.map(s => s.typeLine), ['Frost Wave', 'Frost Wave', 'Frost Wave', 'Wave', 'Storm Rune'])
  deepStrictEqual(item.socketedItems[0].socket, 0)
  deepStrictEqual(item.socketedItems[4].requirements, undefined)
  deepStrictEqual(mapPoe2ItemDetails(raw, true).socketedItems.length, 6)
})

Deno.test('PoE2 keeps active skill pages in display order and attaches requirements to each support', () => {
  const level = { name: 'Level', values: [['51', 0]], suffix: '(gem)' }
  const raw = {
    secDescrText: 'Builds energy on hit.',
    requirements: [level],
    gemTabs: [
      { name: 'Wave', pages: [{ skillName: 'Empty' }, { stats: ['Deals cold damage'] }] },
      { name: 'Release', pages: [{
        skillName: 'Burst', description: 'Releases energy.',
        properties: [{ name: 'Cost', values: [['4 Mana', 1]], displayMode: 0 }],
      }] },
    ],
    socketedItems: [{
      typeLine: 'Support', requirements: [level],
      supportGemRequirements: [{ name: '+5 [Dexterity|Dex]', values: [['(5)', 0]] }],
    }],
  }
  const skill = mapPoe2ItemDetails(raw, true)
  deepStrictEqual(skill.skillDescription, 'Builds energy on hit.')
  deepStrictEqual(skill.skillPages, [
    { name: 'Wave', properties: [], stats: ['Deals cold damage'] },
    { name: 'Burst', properties: [{ name: 'Cost', values: ['4 Mana'], valueColors: [1], displayMode: 0 }],
      description: 'Releases energy.', stats: [] },
  ])
  deepStrictEqual(skill.requirements[0].suffix, '(gem)')
  deepStrictEqual(skill.socketedItems[0].requirements, skill.requirements)
  deepStrictEqual(skill.socketedItems[0].supportGemRequirements?.[0].values, ['(5)'])
  const equipment = mapPoe2ItemDetails(raw)
  deepStrictEqual(equipment.skillDescription, undefined)
  deepStrictEqual(equipment.skillPages, undefined)
})

Deno.test('PoE2 keeps modifier flags aligned after splitting lines, item states and flask effects', () => {
  const item = mapPoe2ItemDetails({
    sanctified: true, desecrated: true, mutated: true, doubleCorrupted: true,
    desecratedMods: ['Old first line\nOld second line'],
    properties: Array.from({ length: 6 }, (_, index) => ({ name: String(index), values: [] })),
    implicitMods: [{ description: 'First', flags: { mutated: true } }],
    explicitMods: [
      'Original', { description: 'First line\n\nSecond line', flags: { desecrated: true } },
      { description: 'Last', flags: { crafted: true } },
      { description: 'Locked', flags: { fractured: true } },
    ],
    utilityMods: ['Used when you become Frozen'],
  })
  deepStrictEqual([item.sanctified, item.desecrated, item.mutated], [true, true, true])
  deepStrictEqual(item.doubleCorrupted, true)
  deepStrictEqual(item.desecratedMods, ['Old first line', 'Old second line'])
  deepStrictEqual(item.properties.length, 6)
  deepStrictEqual(item.implicitModFlags, [{ mutated: true }])
  deepStrictEqual(item.explicitMods, ['Original', 'First line', 'Second line', 'Last', 'Locked'])
  deepStrictEqual(item.explicitModFlags, [
    {}, { desecrated: true }, { desecrated: true }, { crafted: true }, { fractured: true },
  ])
  deepStrictEqual(item.utilityMods, ['Used when you become Frozen'])
})

Deno.test('PoE2 Directory display metadata discards nested raw objects, notes and unrecognized flags', () => {
  const privateFields = { id: 'private-id', note: 'private-note', extended: { hidden: 'private-data' } }
  const property = { ...privateFields, name: 'Level', values: [['14', 1, privateFields], [privateFields, 2]], suffix: privateFields }
  const details = mapPoe2ItemDetails({
    ...privateFields,
    properties: [property], weaponRequirements: [property], supportGemRequirements: [property],
    grantedSkills: [property], requirements: [property],
    socketedItems: [{
      typeLine: 'Support', note: 'private-note', socketedItems: [privateFields], properties: [property],
      socketedIcon: privateFields, socket: privateFields,
      requirements: [property], supportGemRequirements: [property],
    }],
    sockets: [{ ...privateFields, group: 0, type: 'gem', item: privateFields }],
    implicitMods: [{ description: 'Implicit', ...privateFields, flags: { ...privateFields, private: true } }],
    explicitMods: [{ description: 'Explicit', flags: { crafted: true, mutated: privateFields } }],
    runeMods: [{ ...privateFields, description: 'Rune effect' }],
    frameTypeId: privateFields,
    secDescrText: privateFields, flavourTextNote: 'private-note',
    gemTabs: [{ ...privateFields, name: privateFields, pages: [{
      ...privateFields, skillName: privateFields, description: privateFields, properties: [property],
      stats: ['Skill effect', { description: 'private-description' }, privateFields],
    }] }],
  }, true)
  doesNotMatch(JSON.stringify(details), /private/)
  deepStrictEqual(details.grantedSkills[0].values, ['14'])
  deepStrictEqual(details.socketedItems[0].level, 14)
  deepStrictEqual(details.explicitModFlags, [{ crafted: true }])
  deepStrictEqual(details.skillPages?.[0].stats, ['Skill effect'])
})
