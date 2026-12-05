import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { ACCENTS } from '../src/lib/theme/src/accents'

const APP = join(import.meta.dirname, '..')
const TRACK = join(APP, 'src', 'lib', 'time', 'src', 'track')
const THEMES = join(APP, '..', '..', 'packages', 'themes', 'src')
const FLOOR = 4.5
type Rgb = [number, number, number]
type Palette = Record<string, Rgb>
const SCHEMES = ['dark', 'light'] as const
const CARDS: Record<string, Record<string, string[]>> = {
  'Now.svelte': { '.hero': ['.since', ''], '.tile': [''], '.tile.on': [''] },
}
const PLAIN: Record<string, string[]> = {
  'Now.svelte': ['.tick.quiet', '.said', '.tile.add', '.long', '.words', '.hint'],
  'Stats.svelte': ['.share', '.none', '.unset .name'],
  'ActivitiesPage.svelte': ['.goals', '.hint', '.empty'],
  'ActivityPage.svelte': ['.hint'],
  'Spent.svelte': ['.sum'],
  'Asks.svelte': ['.what'],
}
const rgb = (hex: string): Rgb =>
  [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255) as unknown as Rgb
const mixed = (one: Rgb, other: Rgb, share: number): Rgb =>
  one.map((value, at) => value * share + (other[at] ?? 0) * (1 - share)) as unknown as Rgb
function light(colour: Rgb): number {
  const [r, g, b] = colour.map((one) => (one <= 0.03928 ? one / 12.92 : ((one + 0.055) / 1.055) ** 2.4)) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function ratio(one: Rgb, other: Rgb): number {
  const [high, low] = [light(one), light(other)].sort((a, b) => b - a) as [number, number]
  return (high + 0.05) / (low + 0.05)
}
function declared(css: string, scheme: string): Palette {
  const blocks = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter(([, selector = '']) =>
    selector.split(',').some((one) => one.trim() === `[data-theme='${scheme}']`),
  )
  return Object.fromEntries(
    blocks.flatMap(([, , body = '']) =>
      [...body.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map(([, name = '', hex = '']) => [name, rgb(hex)]),
    ),
  )
}
const sheet = (name: string) => readFileSync(join(THEMES, name), 'utf8')
const PALETTES = ['tokens.css', 'glass.css', 'contrast.css', 'wallpaper.css'].flatMap((name) =>
  SCHEMES.map((scheme): [string, (typeof SCHEMES)[number], Palette] => [
    `${name}, ${scheme}`,
    scheme,
    { ...declared(sheet('tokens.css'), scheme), ...declared(sheet(name), scheme) },
  ]),
)
const text = (file: string) => readFileSync(join(TRACK, file), 'utf8')
function ruleOf(file: string, selector: string): string {
  const found = [...text(file).matchAll(/\n {2}([^\s{][^{}\n]*) \{\n([^{}]*)\}/g)].find((one) => one[1] === selector)
  if (!found) throw new Error(`no ${selector} in ${file}`)
  return found[2] ?? ''
}
const GROUND = /background: color-mix\(in srgb, var\(--tint\) (\d+)%, var\((--[\w-]+)\)\)/
const INK = /(?:^|\n)\s*color: var\((--[\w-]+)\)/
function inkOf(file: string, card: string, selector: string): string {
  const own = INK.exec(ruleOf(file, selector || card))?.[1]
  return own ?? '--text'
}
const token = (palette: Palette, name: string): Rgb => {
  const found = palette[name]
  if (!found) throw new Error(`no ${name}`)
  return found
}
describe('words on the tinted cards of Orden Track (lxorb/orden-issues#1886)', () => {
  test.each(PALETTES)('clear the floor on every accent an activity can take, in %s', (_, scheme, palette) => {
    const short = Object.entries(CARDS).flatMap(([file, cards]) =>
      Object.entries(cards).flatMap(([card, words]) => {
        const [, share = '', under = ''] = GROUND.exec(ruleOf(file, card)) ?? []
        expect(share, `${file} ${card} is tinted`).not.toBe('')
        const tints: [string, Rgb][] = [
          ...ACCENTS.map((one): [string, Rgb] => [one.id, rgb(one[scheme])]),
          ['not set', token(palette, '--muted')],
        ]
        return words.flatMap((word) =>
          tints.flatMap(([name, tint]) => {
            const ground = mixed(tint, token(palette, under), Number(share) / 100)
            const held = ratio(token(palette, inkOf(file, card, word)), ground)
            return held < FLOOR ? [`${file} ${word || card} on ${name} ${held.toFixed(2)}`] : []
          }),
        )
      }),
    )
    expect(short).toEqual([])
  })
  test('and every tinted card and every muted word of the screens is one of those', () => {
    const files = readdirSync(TRACK).filter((name) => name.endsWith('.svelte'))
    const tinted: string[] = []
    const muted: string[] = []
    for (const file of files) {
      for (const [, selector = '', body = ''] of text(file).matchAll(/\n {2}([^\s{][^{}\n]*) \{\n([^{}]*)\}/g)) {
        if (GROUND.test(body) && !body.includes('var(--bg))')) tinted.push(`${file} ${selector}`)
        if (/(?:^|\n)\s*color: var\(--(?:muted|faint)/.test(body)) muted.push(`${file} ${selector}`)
      }
    }
    const cards = Object.entries(CARDS).flatMap(([file, all]) => Object.keys(all).map((card) => `${file} ${card}`))
    const known = [
      ...Object.entries(CARDS).flatMap(([file, all]) =>
        Object.values(all).flatMap((words) => words.filter(Boolean).map((word) => `${file} ${word}`)),
      ),
      ...Object.entries(PLAIN).flatMap(([file, all]) => all.map((word) => `${file} ${word}`)),
    ]
    expect(tinted.sort()).toEqual(cards.sort())
    expect(muted.filter((one) => !known.includes(one))).toEqual([])
  })
})
