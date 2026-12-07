import { describe, expect, test } from 'vitest'
import { hexOfHsv, hsvOf, typedHex } from './colour-pick'

describe('a colour picked by hue, saturation and value', () => {
  test('goes round to the same hex it came from', () => {
    for (const hex of [
      '#ff0000',
      '#00ff00',
      '#0000ff',
      '#7c5cff',
      '#e0895c',
      '#221d18',
      '#ffffff',
      '#000000',
      '#808080',
    ]) {
      const hsv = hsvOf(hex)
      if (!hsv) throw new Error(hex)
      expect(hexOfHsv(hsv)).toBe(hex)
    }
  })
  test('reads the primaries where a wheel has them', () => {
    expect(hsvOf('#ff0000')).toEqual({ hue: 0, saturation: 1, value: 1 })
    expect(hsvOf('#00ff00')?.hue).toBe(120)
    expect(hsvOf('#0000ff')?.hue).toBe(240)
  })
  test('a grey has no saturation and keeps its hue at nothing', () => {
    expect(hsvOf('#808080')).toMatchObject({ hue: 0, saturation: 0 })
  })
  test('holds a hue past a full turn and values past the ends to the ends', () => {
    expect(hexOfHsv({ hue: 480, saturation: 1, value: 1 })).toBe('#00ff00')
    expect(hexOfHsv({ hue: 0, saturation: 2, value: -1 })).toBe('#000000')
  })
  test('is not read from something that is not a colour', () => {
    expect(hsvOf('ink')).toBeNull()
  })
})
describe('a hex typed in', () => {
  test('is taken with or without its mark, short or long, in any case', () => {
    expect(typedHex('#ABC')).toBe('#aabbcc')
    expect(typedHex(' e0895c ')).toBe('#e0895c')
  })
  test('is refused when it is not one', () => {
    expect(typedHex('#12345')).toBeNull()
    expect(typedHex('blue')).toBeNull()
  })
})
