import { describe, expect, test } from 'vitest'
import { tokensOn } from '../src/gallery/css'
import { isNewer, readIndex } from '../src/gallery/registry'
import { review } from '../src/gallery/validate'

const PAIR = `[data-theme=light] { --bg: #fff; --text: #111 }\n[data-theme=dark] { --bg: #000; --text: #eee }\n#write p { margin: 0 }`
describe('the theme catalogue', () => {
  test('reads an index, keeps each id once and drops what is not a theme', () => {
    const rose = {
      id: 'rose',
      name: 'Rose',
      author: 'Orden',
      version: '1.0.0',
      description: 'A warm one',
      tags: ['warm'],
      licence: 'MIT',
      variants: ['light', 'dark'],
      updated: '2026-01-01',
      palettes: { light: { '--bg': '#fff' }, dark: { '--bg': '#000' } },
    }
    const themes = readIndex({ themes: [rose, rose, { id: 'broken' }, 'nothing'] })
    expect(themes.map((one) => one.id)).toEqual(['rose'])
    expect(themes[0]?.palettes.dark).toEqual({ '--bg': '#000' })
    expect(readIndex(null)).toEqual([])
  })
  test('compares versions number by number', () => {
    expect(isNewer('1.2.0', '1.1.9')).toBe(true)
    expect(isNewer('1.10.0', '1.9.0')).toBe(true)
    expect(isNewer('1.0.0', '1.0.0')).toBe(false)
    expect(isNewer('0.9', '1.0.0')).toBe(false)
  })
})
describe('the theme reviewer', () => {
  test('keeps token blocks and prose rules, refuses what reaches past them', () => {
    const reviewed = review(`${PAIR}\nbody { background: url(x) }`)
    expect(reviewed.variants).toEqual(['light', 'dark'])
    expect(reviewed.css).toContain('--bg: #fff')
    expect(reviewed.css).not.toContain('url(x)')
    expect(reviewed.refused.length).toBeGreaterThan(0)
  })
})
describe('a picker card', () => {
  test('wears the tokens a theme states, whatever else the theme holds', () => {
    expect(tokensOn('.card', `${PAIR}\nbody { color: red; --bg: #123 }`)).toBe(
      `:where(.card)[data-theme=light] {--bg: #fff; --text: #111;}
:where(.card)[data-theme=dark] {--bg: #000; --text: #eee;}
:where(.card) > * {--bg: #123;}`,
    )
  })
})
