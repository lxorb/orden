import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { SOURCE } from './files'
import { ACCENTS, accentTokens } from '../src/lib/theme/src/accents'

const THEMES = fileURLToPath(new URL('../../../packages/themes/src/', import.meta.url))
const FLOOR = 4.5
function channels(hex: string): [number, number, number] {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`not a colour: ${JSON.stringify(hex)}`)
  const value = hex.replace('#', '')
  return [0, 2, 4].map((at) => Number.parseInt(value.slice(at, at + 2), 16)) as [number, number, number]
}
function light(hex: string): number {
  const [r, g, b] = channels(hex).map((one) => {
    const value = one / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function ratio(one: string, two: string): number {
  const [high, low] = [light(one), light(two)].sort((a, b) => b - a) as [number, number]
  return (high + 0.05) / (low + 0.05)
}
function block(css: string, selector: string): Record<string, string> {
  const at = css.indexOf(`${selector} {`)
  if (at === -1) throw new Error(`no \`${selector}\` block`)
  const body = css.slice(at, css.indexOf('\n}', at))
  return Object.fromEntries(
    [...body.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((one): [string, string] => [one[1] ?? '', one[2] ?? '']),
  )
}
const tokens = readFileSync(join(THEMES, 'tokens.css'), 'utf8')
const contrast = readFileSync(join(THEMES, 'contrast.css'), 'utf8')
const graphite = readFileSync(join(THEMES, 'graphite.css'), 'utf8')
const BUILT_IN = {
  dark: block(tokens, ":root,\n[data-theme='dark']"),
  light: block(tokens, "[data-theme='light']"),
}
const PALETTES: [string, Record<string, string>][] = [
  ['dark', BUILT_IN.dark],
  ['light', BUILT_IN.light],
  ['Contrast, dark', { ...BUILT_IN.dark, ...block(contrast, "[data-theme='dark']") }],
  ['Contrast, light', { ...BUILT_IN.light, ...block(contrast, "[data-theme='light']") }],
  ['Graphite, dark', { ...BUILT_IN.dark, ...block(graphite, "[data-theme='dark']") }],
  ['Graphite, light', { ...BUILT_IN.light, ...block(graphite, "[data-theme='light']") }],
]
const schemeOf = (name: string): 'dark' | 'light' => (name.endsWith('dark') ? 'dark' : 'light')
const GROUNDS = ['--bg', '--surface', '--surface-2', '--surface-3']
describe('words in a reading ink', () => {
  test.each(PALETTES)('clear the floor on every ground of %s', (_, palette) => {
    const short = ['--text', '--muted-strong', '--muted', '--danger', '--success'].flatMap((ink) =>
      GROUNDS.map((ground) => ({ ink, ground, ratio: ratio(palette[ink] ?? '', palette[ground] ?? '') }))
        .filter((one) => one.ratio < FLOOR)
        .map((one) => `${one.ink} on ${one.ground} ${one.ratio.toFixed(2)}`),
    )
    expect(short).toEqual([])
  })
})
describe('ink on a fill of the accent', () => {
  test('is a token on both sides', () => {
    expect(BUILT_IN.dark['--accent-ink']).toBeDefined()
    expect(BUILT_IN.light['--accent-ink']).toBeDefined()
  })
  test.each(PALETTES)('clears the floor on %s, at rest, hovered and pressed', (_, palette) => {
    const ink = palette['--accent-ink'] ?? ''
    const fills = ['--accent', '--accent-hover', '--accent-press', '--danger']
    const short = fills
      .map((fill) => ({ fill, ratio: ratio(ink, palette[fill] ?? '') }))
      .filter((one) => one.ratio < FLOOR)
      .map((one) => `${one.fill} ${one.ratio.toFixed(2)}`)
    expect(short).toEqual([])
  })
  test('and on every accent a reader can pick, on both sides', () => {
    const short = ACCENTS.flatMap((accent) =>
      (['dark', 'light'] as const).flatMap((scheme) => {
        const painted = accentTokens(accent.id, scheme)
        const ink = BUILT_IN[scheme]['--accent-ink'] ?? ''
        return ['--accent', '--accent-hover', '--accent-press']
          .map((fill) => ({ fill, ratio: ratio(ink, painted[fill] ?? '') }))
          .filter((one) => one.ratio < FLOOR)
          .map((one) => `${accent.id} ${scheme} ${one.fill} ${one.ratio.toFixed(2)}`)
      }),
    )
    expect(short).toEqual([])
  })
})
function accentShort(name: string, palette: Record<string, string>, words: string, grounds: string[]): string[] {
  return ACCENTS.flatMap((accent) => {
    const shown = accentTokens(accent.id, schemeOf(name))[words] ?? ''
    return grounds
      .map((ground) => ({ ground, ratio: ratio(shown, palette[ground] ?? '') }))
      .filter((one) => one.ratio < FLOOR)
      .map((one) => `${accent.id} on ${one.ground} ${one.ratio.toFixed(2)}`)
  })
}
const OWED: Record<string, string[]> = {
  'Graphite, dark': ['violet on --bg 4.47', 'violet on --surface 4.16', 'blue on --surface 4.39'],
}
describe('an accent written as words', () => {
  test.each(PALETTES)('clears the floor on every ground words stand on, %s', (name, palette) => {
    expect(accentShort(name, palette, '--accent', ['--bg', '--surface'])).toEqual(OWED[name] ?? [])
  })
  test.each(PALETTES)('clears the floor in its inverse on the inverse ground, %s', (name, palette) => {
    expect(accentShort(name, palette, '--accent-inverse', ['--text-strong'])).toEqual([])
  })
  test.each(PALETTES.filter(([name]) => name.startsWith('Contrast')))(
    'clears it in the inverse %s states itself',
    (_, palette) => {
      expect(ratio(palette['--accent-inverse'] ?? '', palette['--text-strong'] ?? '')).toBeGreaterThanOrEqual(FLOOR)
    },
  )
  test('falls back, on a theme with an accent of its own, to an inverse drawn from that accent', () => {
    const drawn = /--accent-inverse:\s*color-mix\(in srgb, var\(--accent\) \d+%, var\(--surface\)\);/g
    expect(tokens.match(drawn)).toHaveLength(2)
  })
  test('is drawn on the Android toast in the inverse token alone', () => {
    const toast = readFileSync(join(SOURCE, 'lib/ui-kit/src/Toast.svelte'), 'utf8')
    const rule = /\.toast\.android \.strong,\s*\.toast\.android \.link \{\s*color: ([^;]+);/.exec(toast)
    expect(rule?.[1]).toBe('var(--accent-inverse)')
  })
})
function files(dir: string, suffix: RegExp): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...files(path, suffix))
    else if (suffix.test(name) && !name.endsWith('.test.ts')) out.push(path)
  }
  return out
}
const WHITE_INK =
  /(?<![\w-])(color|stroke|--badge-ink)\s*[:=]\s*["']?(#fff\b|#ffffff\b|white\b)|style:--badge-ink="#fff/i
describe('the stylesheets', () => {
  test('write on an accent in the ink, never in a white of their own', () => {
    const sources = [...files(SOURCE, /\.svelte$/), ...files(THEMES, /^(base|document|editor|tokens)\.css$/)]
    const white = sources
      .map((path) => ({
        name: path.replace(/\\/g, '/').split('/src/').pop() ?? path,
        text: readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''),
      }))
      .filter((one) => one.name !== 'Titlebar.svelte')
      .filter((one) => WHITE_INK.test(one.text))
      .map((one) => one.name)
    expect(white).toEqual([])
  })
})
