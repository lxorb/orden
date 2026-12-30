import { describe, expect, test } from 'vitest'
import { lookIn } from './look'

const LOOK = {
  theme: 'glass',
  scheme: 'dark',
  values: { '*': { accent: 'blue' }, glass: { blur: 12 } },
}
describe('a look kept with the account', () => {
  test('is a theme, a scheme, the values chosen for them and a stylesheet', () => {
    for (const look of [LOOK, { ...LOOK, theme: 'file:My Theme', css: ':root{}' }]) expect(lookIn(look)).toEqual(look)
  })
  test('keeps the values of a file theme under its own name', () => {
    const named = `file:${'a'.repeat(60)} b`
    const look = {
      theme: 'file:My Theme',
      scheme: 'light',
      values: { '*': { accent: 'blue' }, 'file:My Theme': { warmth: 70 }, [named]: { warmth: 5 } },
    }
    expect(lookIn(look)).toEqual(look)
  })
  test('is none without a theme and a scheme', () => {
    for (const wrong of [{ scheme: 'dim' }, { theme: '../up' }, { theme: 'file:a/b' }, { theme: undefined }])
      expect(lookIn({ ...LOOK, ...wrong })).toBeNull()
    expect(lookIn(null)).toBeNull()
  })
  test('keeps what it can and drops the rest', () => {
    const values = { '*': { accent: 'blue', odd: [1] }, 'bad name': { a: 1 }, 'file:a/b': { warmth: 1 } }
    const kept = { theme: 'glass', scheme: 'dark', values: { '*': { accent: 'blue' } } }
    expect(lookIn({ ...LOOK, values, css: '', later: 'a field from a newer build' })).toEqual(kept)
    expect(lookIn({ ...LOOK, values, css: 'x'.repeat(32 * 1024 + 1) })).toEqual(kept)
  })
})
