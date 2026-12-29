import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { ACCENTS, accentTokens, DEFAULT_ACCENT } from '../src/lib/theme/src/accents'
import { ROOT } from './files'

type Palette = Record<string, string>
const FLOOR = 4.5
function light(hex: string): number {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`not a colour: ${JSON.stringify(hex)}`)
  const [r = 0, g = 0, b = 0] = [1, 3, 5]
    .map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function tooFaint(inks: Palette, names: string[], palette: Palette, grounds: string[]): string[] {
  return names.flatMap((name) =>
    grounds.flatMap((ground) => {
      const [low = 0, high = 0] = [light(inks[name] ?? ''), light(palette[ground] ?? '')].sort((a, b) => a - b)
      const ratio = (high + 0.05) / (low + 0.05)
      return ratio < FLOOR ? [`${name} on ${ground} ${ratio.toFixed(2)}`] : []
    }),
  )
}
function palette(sheet: string, scheme: string): Palette {
  const css = readFileSync(join(ROOT, 'packages/themes/src', sheet), 'utf8')
  const body = new RegExp(`\\[data-theme='${scheme}'\\] \\{([^}]*)`).exec(css)?.[1]
  if (!body) throw new Error(`no ${scheme} in ${sheet}`)
  const said = [...body.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\b/gi)]
  return Object.fromEntries(said.map(([, name = '', hex = '']): [string, string] => [name, hex]))
}
const THEMES = ['tokens.css', 'contrast.css', 'graphite.css'].flatMap((sheet) =>
  (['dark', 'light'] as const).map((scheme) => ({
    sheet,
    scheme,
    colours: { ...palette('tokens.css', scheme), ...palette(sheet, scheme) },
  })),
)
const FILLS = ['--accent', '--accent-hover', '--accent-press']

test.each(THEMES)('words can be read on every ground and fill of $sheet, $scheme', ({ colours }) => {
  const inks = ['--text', '--muted-strong', '--muted', '--danger', '--success']
  expect(tooFaint(colours, inks, colours, ['--bg', '--surface', '--surface-2', '--surface-3'])).toEqual([])
  expect(tooFaint(colours, ['--accent-ink'], colours, [...FILLS, '--danger'])).toEqual([])
})
test.each(['dark', 'light'] as const)('tokens.css starts with the default accent, %s', (scheme) => {
  expect(palette('tokens.css', scheme)['--accent']).toBe(accentTokens(DEFAULT_ACCENT, scheme)['--accent'])
})
test.each(THEMES)('every accent can be read as words and written on in $sheet, $scheme', (theme) => {
  const { sheet, scheme, colours } = theme
  for (const { id } of ACCENTS) {
    const accent = accentTokens(id, scheme)
    const name = `${id} ${sheet} ${scheme}`
    expect(tooFaint(accent, ['--accent'], colours, ['--bg', '--surface']), name).toEqual([])
    expect(tooFaint(accent, ['--accent-inverse'], colours, ['--text-strong']), name).toEqual([])
    if (sheet === 'tokens.css') expect(tooFaint(colours, ['--accent-ink'], accent, FILLS), name).toEqual([])
  }
})
