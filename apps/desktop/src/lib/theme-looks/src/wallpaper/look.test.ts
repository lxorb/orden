import { wallpaperCss } from '@orden/themes/wallpaper'
import { describe, expect, test } from 'vitest'
import { AA, over, ratio, type Rgb, SHARP, type Span } from '../../../ui-controls/src/legibility'
import { type Palette, paletteOf } from './floors'
import type { Held } from './held'
import {
  aimFor,
  type Colours,
  type Dials,
  floorsOf,
  grained,
  grainOf,
  placement,
  TINT_INITIAL,
  tintOf,
  wallpaperRule,
} from './look'

const SIDES = ['dark', 'light'] as const
type Side = (typeof SIDES)[number]
function palette(side: Side): Palette {
  const found = paletteOf(wallpaperCss, side)
  if (!found) throw new Error(`wallpaper.css states no ${side} palette`)
  return found
}
const PAPER: Record<Side, Rgb> = { dark: [14, 16, 19], light: [251, 252, 253] }
function colours(side: Side): Colours {
  const one = palette(side)
  return { palette: one, field: { least: PAPER[side], most: one.text } }
}
const PICTURES: Record<string, Span> = {
  white: { least: [255, 255, 255], most: [255, 255, 255] },
  black: { least: [0, 0, 0], most: [0, 0, 0] },
  'black and white': { least: [0, 0, 0], most: [255, 255, 255] },
  'a bright sky': { least: [124, 196, 255], most: [255, 255, 255] },
  'a night sky': { least: [2, 4, 12], most: [255, 255, 255] },
  'a red sunset': { least: [60, 10, 20], most: [255, 140, 60] },
}
function held(span: Span): Held {
  return {
    picture: 'data:image/png;base64,AAAA',
    blur: 28,
    span,
    mean: '#808080',
    focus: [0.5, 0.5],
  }
}
function stacks(one: Palette, ground: Rgb): Rgb[] {
  const hover = { colour: over(one.text, 8 / 48, one.scrim), alpha: 0.48 }
  const layered = over(one.layer.colour, one.layer.alpha, ground)
  return [ground, over(hover.colour, hover.alpha, ground), layered, over(hover.colour, hover.alpha, layered)]
}
describe('every end of every dial', () => {
  for (const side of SIDES) {
    for (const [name, span] of Object.entries(PICTURES)) {
      for (const blur of [0, 8, 60]) {
        for (const grain of [0, 100]) {
          test(`${side}, ${name}, blur ${blur}, grain ${grain}`, () => {
            const sides = colours(side)
            const floors = floorsOf(held(span), side, { blur, grain }, sides, 0.5)
            const under = grained(span, grain)
            const aim = aimFor(blur)
            for (const dim of [0, 0.9]) {
              const scrim = floors.chrome + (1 - floors.chrome) * dim
              for (const corner of [under.least, under.most]) {
                for (const ground of stacks(sides.palette, over(sides.palette.scrim, scrim, corner))) {
                  expect(ratio(sides.palette.ink, ground)).toBeGreaterThanOrEqual(aim - 0.01)
                }
              }
            }
          })
        }
      }
    }
  }
  test('a sharp picture aims higher than a soft one, and AA past a soft blur', () => {
    expect(aimFor(0)).toBe(SHARP)
    expect(aimFor(16)).toBe(AA)
    expect(aimFor(60)).toBe(AA)
    expect(aimFor(8)).toBeGreaterThan(AA)
    const sides = colours('dark')
    const span = PICTURES['a bright sky']!
    const sharp = floorsOf(held(span), 'dark', { blur: 0, grain: 0 }, sides, 0.5)
    const soft = floorsOf(held(span), 'dark', { blur: 40, grain: 0 }, sides, 0.5)
    expect(sharp.chrome).toBeGreaterThan(soft.chrome)
  })
  test('grain widens what the picture holds, and only as far as its noise reaches', () => {
    const span = { least: [100, 100, 100], most: [150, 150, 150] } as Span
    expect(grained(span, 0)).toEqual(span)
    const most = grained(span, 100)
    expect(most.least[0]).toBeLessThan(100)
    expect(most.most[0]).toBeGreaterThan(150)
    expect(grainOf(0)).toBe('none')
    expect(grainOf(50)).toMatch(/^url\("data:image\/svg\+xml,/)
  })
  test('a picture an older build made keeps its own floor', () => {
    const older: Held = {
      picture: 'data:image/png;base64,AAAA',
      blur: 28,
      focus: [0.5, 0.5],
      dark: { floor: 0.52, ground: '#202630' },
      light: { floor: 0.61, ground: '#e9ecf2' },
    }
    const floors = floorsOf(older, 'dark', { blur: 28, grain: 0 }, colours('dark'), 0.5)
    expect(floors.chrome).toBe(0.52)
  })
})
describe('where the picture is laid', () => {
  test('always fills the window, centred on its focal point', () => {
    expect(placement({ ...held(PICTURES.white!), focus: [0.2, 0.75] })).toBe('20% 75%')
    expect(placement(null)).toBe('50% 50%')
    expect(wallpaperCss).toContain('var(--wallpaper-position, center) / cover no-repeat')
    expect(wallpaperCss).not.toMatch(/--wallpaper-(size|repeat)/)
  })
})
describe('the rule', () => {
  const dials: Dials = { blur: 28, dim: 10, grain: 0, empty: true, tint: TINT_INITIAL }
  const both = { dark: colours('dark'), light: colours('light') }
  const fields = { dark: 0.53, light: 0.51 }
  test('says the picture, each side’s floor, the tint and the dials', () => {
    const rule = wallpaperRule({ light: held(PICTURES.white!), dark: null }, dials, both, fields)
    expect(rule).toContain('--wallpaper-picture: url("data:image/png;base64,AAAA");')
    for (const side of SIDES) expect(rule).toMatch(new RegExp(`--wallpaper-floor-${side}: \\d+%;`))
    expect(rule).toContain('--orden-dim: 10%;')
    expect(rule).toContain(`--wallpaper-tint: ${TINT_INITIAL}%;`)
    expect(rule).toContain('--empty-ground: transparent;')
    expect(rule).not.toMatch(/--wallpaper-(paper|terminal)-/)
    expect(rule).not.toContain(":root[data-theme='dark']")
  })
  test('lays exactly the tint asked, from none to all, and nothing under it on any page', () => {
    for (const tint of [0, 37, 100]) {
      const rule = wallpaperRule({ light: held(PICTURES.white!), dark: null }, { ...dials, tint }, both, fields)
      expect(rule).toContain(`--wallpaper-tint: ${tint}%;`)
    }
    expect(tintOf(-5)).toBe(0)
    expect(tintOf(140)).toBe(100)
    expect(tintOf(Number.NaN)).toBe(TINT_INITIAL)
    expect(TINT_INITIAL).toBeGreaterThan(20)
    expect(TINT_INITIAL).toBeLessThan(80)
    expect(wallpaperCss).toContain('--content-alpha: var(--wallpaper-tint, 50%);')
    expect(wallpaperCss).toContain('--content-ground: color-mix(in srgb, var(--bg) var(--content-alpha), transparent);')
    expect(wallpaperCss).toContain('--page-ground: transparent;')
    expect(wallpaperCss).not.toContain('--terminal-ground')
  })
  test('at no tint the picture shows as it is: the readability scrim goes too, and any tint keeps it', () => {
    const floorOf = (rule: string, side: Side) =>
      Number(new RegExp(`--wallpaper-floor-${side}: (\\d+)%;`).exec(rule)?.[1] ?? Number.NaN)
    for (const light of [PICTURES['black and white']!, PICTURES['a night sky']!]) {
      const pictures = { light: held(light), dark: null }
      const bare = wallpaperRule(pictures, { ...dials, tint: 0 }, both, fields)
      const kept = wallpaperRule(pictures, { ...dials, tint: 1 }, both, fields)
      const usual = wallpaperRule(pictures, dials, both, fields)
      for (const side of SIDES) {
        expect(floorOf(bare, side)).toBe(0)
        expect(bare).toContain(`--wallpaper-ground-${side}: #808080;`)
        expect(floorOf(kept, side)).toBeGreaterThan(0)
        expect(floorOf(kept, side)).toBe(floorOf(usual, side))
      }
    }
    for (const side of SIDES) {
      const field = wallpaperRule({ light: null, dark: null }, { ...dials, tint: 0 }, both, fields)
      expect(floorOf(field, side)).toBe(0)
    }
    const chrome = (said: object) =>
      floorsOf(held(PICTURES.white!), 'dark', { blur: 28, grain: 0, ...said }, colours('dark'), 0.5).chrome
    expect(chrome({ tint: -3 })).toBe(0)
    expect(chrome({})).toBeGreaterThan(0)
    expect(wallpaperCss).toMatch(/prefers-reduced-transparency[\s\S]*--wallpaper-floor: max\(85%/)
  })
  test('an empty pane shows the picture or the tinted paper', () => {
    const rule = wallpaperRule({ light: held(PICTURES.white!), dark: null }, { ...dials, empty: false }, both, fields)
    expect(rule).toContain('--empty-ground: var(--content-ground);')
  })
  test('gives the dark side its own picture where it has one', () => {
    const dark = { ...held(PICTURES.black!), picture: 'data:image/png;base64,BBBB' }
    const rule = wallpaperRule({ light: held(PICTURES.white!), dark }, dials, both, fields)
    expect(rule).toContain(":root[data-theme='dark'] {")
    expect(rule.slice(rule.indexOf(":root[data-theme='dark']"))).toContain('BBBB')
  })
})
