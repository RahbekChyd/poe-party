export function getPoe2EquipmentSlot(inventoryId: string | undefined, x: number | undefined) {
  if (typeof x !== 'number' || !Number.isInteger(x) || x < 0) return inventoryId ?? null

  switch (inventoryId) {
    case 'Flask': return x < 2 ? `Flask ${x + 1}` : `Charm ${x - 1}`
    case 'Chakra': return `Chakra ${x + 1}`
    default: return inventoryId ?? null
  }
}
