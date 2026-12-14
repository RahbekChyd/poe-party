import { deepStrictEqual } from 'node:assert/strict'
import { getPoe2EquipmentSlot } from './poe2-character-profile.ts'

Deno.test('PoE2 keeps both flasks, charms, and chakra slots distinct', () => {
  deepStrictEqual([0, 1, 2, 3].map((x) => getPoe2EquipmentSlot('Flask', x)), [
    'Flask 1', 'Flask 2', 'Charm 1', 'Charm 2',
  ])
  deepStrictEqual(getPoe2EquipmentSlot('Chakra', 1), 'Chakra 2')
  deepStrictEqual(getPoe2EquipmentSlot('Weapon2', undefined), 'Weapon2')
  deepStrictEqual(getPoe2EquipmentSlot(undefined, undefined), null)
})
