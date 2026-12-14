import { describe, expect, it } from 'vitest'
import { getPoePortrait } from './poe-class-art'

describe('PoE character portraits', () => {
  it('resolves a named PoE2 ascendancy before the numeric slot', () => {
    expect(getPoePortrait('Abyssal Lich', 1, 'poe2')).toEqual({
      game: 'poe2',
      className: 'Witch',
      ascendancy: 'Abyssal Lich',
      image: {
        src: 'https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/73854d1d3484e99dac5a4f82f3b6e0ab9ee45c18/assets/background-witch.webp',
        frame: { column: 1, row: 1, columns: 3, rows: 2 },
      },
    })
  })

  it('preserves empty slots in the PoE2 atlas mapping', () => {
    expect(getPoePortrait('Ranger', 3, 'poe2')).toMatchObject({
      className: 'Ranger',
      ascendancy: 'Pathfinder',
      image: { frame: { column: 1, row: 1, columns: 2, rows: 2 } },
    })
    for (const slot of [0, 2, 99, null]) {
      expect(getPoePortrait('Ranger', slot, 'poe2')).toMatchObject({
        className: 'Ranger',
        ascendancy: null,
        image: { frame: { column: 0, row: 0, columns: 2, rows: 2 } },
      })
    }
  })

  it('uses the artwork specific to each game when names overlap', () => {
    expect(getPoePortrait('Ranger', 2, 'poe1')).toMatchObject({
      ascendancy: 'Deadeye',
      image: { src: '/class-art/ascendancies/Deadeye.png' },
    })
    expect(getPoePortrait('Deadeye', null, 'poe2')).toMatchObject({
      className: 'Ranger',
      ascendancy: 'Deadeye',
      image: {
        src: expect.stringMatching(/\/assets\/background-ranger\.webp$/),
        frame: { column: 1, row: 0, columns: 2, rows: 2 },
      },
    })
  })

  it('keeps the original label and renders no image for unknown PoE2 classes', () => {
    for (const className of ['Future class', 'constructor', '__proto__', null]) {
      expect(getPoePortrait(className, 1, 'poe2')).toEqual({
        game: 'poe2',
        className,
        ascendancy: null,
        image: null,
      })
    }
  })
})
