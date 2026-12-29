import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { ACCENTS, accentSetting, accentTokens, over, type Rgb, ratio, rgbOf } from '../src/lib/theme/src/api'
import { ROOT, SOURCE, svelte, walk } from './files'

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
  expect(palette('tokens.css', scheme)['--accent']).toBe(
    accentTokens(String(accentSetting().initial), scheme)['--accent'],
  )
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
const sheet = (name: string) => readFileSync(join(ROOT, 'packages/themes/src', name), 'utf8')
const rulesOf = (css: string) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, head = '', body = '']) => ({ head, body }))
const saidIn = (body: string): Palette =>
  Object.fromEntries(
    [...body.matchAll(/(?:^|[;\n])\s*([\w-]+):\s*([^;]+)/g)].map(([, name = '', value = '']) => [name, value]),
  )
interface Paint {
  rgb: Rgb
  alpha: number
}
function painted(value: string, tokens: Palette): Paint | null {
  const named = /^var\((--[\w-]+)\)$/.exec(value)?.[1]
  if (named) return tokens[named] ? painted(tokens[named], tokens) : null
  value = value.replace('var(--own)', tokens['--own'] ?? '')
  const mix = /^color-mix\(\s*in srgb,\s*(var\([^)]*\)|#\w+) (\d+)%,\s*(.+?)\s*\)$/s.exec(value)
  if (mix) {
    const [, one = '', much = '', other = ''] = mix
    const top = painted(one, tokens)
    if (other === 'transparent') return top && { rgb: top.rgb, alpha: (top.alpha * Number(much)) / 100 }
    const under = painted(other, tokens)
    return top && under?.alpha === 1 ? { rgb: over(top.rgb, Number(much) / 100, under.rgb), alpha: 1 } : null
  }
  if (value === 'transparent') return { rgb: [0, 0, 0], alpha: 0 }
  const rgb = rgbOf(value)
  return rgb && { rgb, alpha: Number(/\/ ([\d.]+)\)$/.exec(value)?.[1] ?? 1) }
}
const PAIRS = [
  ...['--text', '--muted-strong', '--muted', '--accent-word', '--danger-word', '--success-word'].map((ink) => ({
    ground: 'transparent',
    ink: `var(${ink})`,
    where: 'an ink on no ground',
  })),
  ...[
    ...walk(SOURCE, svelte),
    ...['base.css', 'press.css', 'editor.css'].map((name) => join(ROOT, 'packages/themes/src', name)),
  ].flatMap((path) => {
    const text = readFileSync(path, 'utf8')
    return rulesOf(svelte(path) ? text.slice(text.lastIndexOf('<style')) : text).flatMap(({ head, body }) => {
      const { background: ground, color: ink } = saidIn(body)
      return ground && ink ? [{ ground, ink, where: `${path.slice(ROOT.length)} ${head.trim()}` }] : []
    })
  }),
]
const answers = (state: string) => {
  const said = ['base.css', 'press.css', 'editor.css'].flatMap((name) =>
    rulesOf(sheet(name)).filter(({ head, body }) => head.includes(state) && body.includes('--muted-lit')),
  )
  expect(said).toHaveLength(2)
  expect(saidIn(said[0]?.body ?? '')).toEqual(saidIn(said[1]?.body ?? ''))
  return saidIn(said[0]?.body ?? '')
}
const STATES = [
  { state: 'rest', inks: {}, veil: '' },
  { state: 'hover', inks: answers(':hover'), veil: 'var(--surface-hover)' },
  { state: 'press', inks: answers(':active'), veil: 'var(--surface-press)' },
]
test('a hover or a press lies over the ground of a control and never takes its place', () => {
  const replaced = ['base.css', 'press.css'].flatMap((name) =>
    rulesOf(sheet(name)).filter(
      ({ head, body }) => /\.orden-.*:(hover|active)\b/.test(head) && /background(-color)?: var\(--surface/.test(body),
    ),
  )
  expect(replaced.map(({ head }) => head.trim())).toEqual([])
})
const OWN = [...sheet('tokens.css').matchAll(/--own: (\d+%)/g)].map(([, much = '']) => much) as [string, string]
test.each(THEMES)(
  'a ground and its ink are read at rest, hovered and pressed in $sheet, $scheme',
  ({ scheme, colours }) => {
    const shared = Object.assign(
      {},
      ...rulesOf(sheet('tokens.css')).flatMap(({ body }) => (/--surface-press|-word/.test(body) ? [saidIn(body)] : [])),
    ) as Palette
    const faint = new Set<string>()
    for (const { id } of ACCENTS) {
      const rest: Palette = {
        ...shared,
        '--own': scheme === 'dark' ? OWN[0] : OWN[1],
        ...colours,
        ...accentTokens(id, scheme),
      }
      for (const { state, inks, veil } of STATES) {
        const tokens = { ...rest }
        for (const [name, value] of Object.entries(inks)) {
          const now = painted(value, rest)
          if (now) tokens[name] = `rgb(${now.rgb.join(' ')})`
        }
        const lit = painted(veil, rest)
        const bare = state === 'rest' ? 'transparent' : ''
        for (const { ground, ink, where } of PAIRS) {
          const own = [':active', ':hover'].find((one) => where.replace(/:not\([^)]*\)/g, '').includes(one))
          if (
            own
              ? !`:${state}`.startsWith(own.replace('active', 'press'))
              : state !== 'rest' && where.includes(':disabled')
          )
            continue
          if (ground === bare) continue
          const fill = painted(ground, tokens)
          const words = painted(ink, tokens)
          if (!fill || !words) continue
          for (const under of [
            '--bg',
            '--surface',
            ...(ground === 'transparent' ? ['--surface-2', '--surface-3'] : []),
          ]) {
            const page = painted(`var(${under})`, rest)
            if (!page) throw new Error(under)
            const filled = over(fill.rgb, fill.alpha, page.rgb)
            const seen = ratio(words.rgb, lit ? over(lit.rgb, lit.alpha, filled) : filled)
            if (seen < FLOOR)
              faint.add(`${ink} on ${ground} over ${under}, ${state}, ${id} ${seen.toFixed(2)} ${where}`)
          }
        }
      }
    }
    expect([...faint]).toEqual([])
  },
)
