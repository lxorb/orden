import { describe, expect, test } from 'vitest'
import { accentColour, ACCENTS, inkOn, nearestAccent, ownColour } from './accents'
import { AA, ratio, type Rgb, rgbOf } from './legibility'

const contrastOf = (one: string, other: string) => ratio(rgbOf(one) as Rgb, rgbOf(other) as Rgb)

describe('the ink on a face of an accent (#2286)', () => {
  test('reads at 4.5 to 1 on every accent, dark and light', () => {
    for (const accent of ACCENTS) {
      for (const scheme of ['dark', 'light'] as const) {
        const fill = accentColour(accent.id, scheme)
        expect(contrastOf(inkOn(fill), fill), `${accent.id} ${scheme}`).toBeGreaterThanOrEqual(AA)
      }
    }
  })
  test('is white on a dark fill and dark on a light one', () => {
    expect(inkOn('#1b1b1b')).toBe('#ffffff')
    expect(inkOn('#f5f5f5')).toBe('#111318')
  })
})
describe('a colour of its own (lxorb/orden-feedback#14)', () => {
  const grounds = { dark: '#111318', light: '#ffffff' } as const
  test('reads against the page in both schemes, whatever was picked', () => {
    for (const picked of ['#ffff00', '#ffffff', '#000000', '#000080', '#7fff00', '#808080', '#ff8800', '#1e90ff']) {
      for (const scheme of ['dark', 'light'] as const) {
        const shown = accentColour(picked, scheme)
        expect(contrastOf(shown, grounds[scheme]), `${picked} ${scheme}`).toBeGreaterThanOrEqual(AA)
        expect(contrastOf(inkOn(shown), shown), `${picked} ${scheme} ink`).toBeGreaterThanOrEqual(AA)
      }
    }
  })
  test('is shown as picked when it already reads', () => {
    expect(accentColour('#c01c28', 'light')).toBe('#c01c28')
    expect(accentColour('#3fcf8e', 'dark')).toBe('#3fcf8e')
  })
  test('is read only as a six digit hex and named by the nearest accent for older apps', () => {
    expect(ownColour(' #FF8800 ')).toBe('#ff8800')
    for (const bad of ['#f80', 'ff8800', 'red', '#ff88001', null, 3]) expect(ownColour(bad)).toBeNull()
    expect(nearestAccent('#ff7f2a')).toBe('orange')
    expect(nearestAccent('#2050ff')).toBe('blue')
  })
})
