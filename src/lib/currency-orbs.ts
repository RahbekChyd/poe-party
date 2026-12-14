import type { PoeGame } from './poe-game'

const poe1Orbs = {
  base: { label: 'Chaos', abbreviation: 'c', url: 'https://web.poecdn.com/image/Art/2DItems/Currency/CurrencyRerollRare.png' },
  divine: { label: 'Divine', abbreviation: 'div', url: 'https://web.poecdn.com/image/Art/2DItems/Currency/CurrencyModValues.png' },
}

const poe2Orbs = {
  base: { label: 'Exalted', abbreviation: 'ex', url: 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lBZGRNb2RUb1JhcmUiLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/ad7c366789/CurrencyAddModToRare.png' },
  divine: { label: 'Divine', abbreviation: 'div', url: 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQ3VycmVuY3lNb2RWYWx1ZXMiLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/2986e220b3/CurrencyModValues.png' },
}

export function getCurrencyOrb(game: PoeGame | null, display: 'chaos' | 'divine') {
  return (game === 'poe2' ? poe2Orbs : poe1Orbs)[display === 'divine' ? 'divine' : 'base']
}
