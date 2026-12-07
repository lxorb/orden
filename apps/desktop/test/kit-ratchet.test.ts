import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import {
  compare,
  explain,
  PALETTES,
  readBaseline,
  ROOT,
  RULES,
  scanRepo,
  scanText,
  written,
  type Rule,
} from '../../../scripts/kit-ratchet'

const COMPONENT = 'apps/desktop/src/lib/somewhere/src/Part.svelte'
const KIT_COMPONENT = 'apps/desktop/src/lib/ui-kit/src/Part.svelte'
const SERVER = 'services/sync/src/sync-server-somewhere/src/page.ts'
const styled = (css: string, markup = '<p>x</p>') => `${markup}\n<style>\n  ${css}\n</style>\n`
const SAMPLES: { rule: Rule; path: string; drawn: string; clean: string }[] = [
  { rule: 'colour', path: COMPONENT, drawn: styled('p { color: #fff; }'), clean: styled('p { color: var(--text); }') },
  {
    rule: 'colour',
    path: COMPONENT,
    drawn: styled('p { border: 1px solid white; }'),
    clean: styled('p { border: 1px solid var(--line); }'),
  },
  {
    rule: 'font',
    path: COMPONENT,
    drawn: styled('p { font-size: 13px; }'),
    clean: styled('p { font-size: var(--font-small); }'),
  },
  {
    rule: 'font',
    path: COMPONENT,
    drawn: styled('p { font-weight: 700; }'),
    clean: styled('p { font-weight: var(--weight-strong); }'),
  },
  {
    rule: 'radius',
    path: COMPONENT,
    drawn: styled('p { border-radius: 6px; }'),
    clean: styled('p { border-radius: 50%; }'),
  },
  {
    rule: 'shadow',
    path: COMPONENT,
    drawn: styled('p { box-shadow: 0 4px 12px rgb(0 0 0 / 0.2); }'),
    clean: styled('p { box-shadow: 0 0 0 1px var(--line); }'),
  },
  {
    rule: 'motion',
    path: COMPONENT,
    drawn: styled('p { transition: opacity 0.2s ease; }'),
    clean: styled('p { transition: opacity var(--dur-fast) var(--ease-out); }'),
  },
  {
    rule: 'spacing',
    path: COMPONENT,
    drawn: styled('p { padding: 6px; }'),
    clean: styled('p { padding: var(--space-2) 0 1px auto; }'),
  },
  {
    rule: 'spacing',
    path: COMPONENT,
    drawn: '<p style="margin-top: 3px">x</p>\n',
    clean: '<p style="margin-top: 0">x</p>\n',
  },
  {
    rule: 'fallback',
    path: COMPONENT,
    drawn: styled('p { gap: var(--space-2, 8px); }'),
    clean: styled('p { gap: var(--space-2, var(--space-1)); }'),
  },
  {
    rule: 'keyframes',
    path: COMPONENT,
    drawn: styled('@keyframes spin { to { transform: rotate(1turn); } }'),
    clean: styled('p { animation: var(--spin); }'),
  },
  {
    rule: 'hand-made',
    path: COMPONENT,
    drawn: '<button class="go" onclick={go}>Go</button>\n',
    clean: '<button class="orden-button is-quiet" onclick={go}>Go</button>\n',
  },
  { rule: 'hand-made', path: COMPONENT, drawn: '<div role="listbox"></div>\n', clean: '<div role="list"></div>\n' },
  {
    rule: 'kit-restyle',
    path: COMPONENT,
    drawn: styled('.list :global(.orden-row) { height: 40px; }'),
    clean: styled('.list { height: 40px; }'),
  },
  {
    rule: 'kit-name',
    path: COMPONENT,
    drawn: styled('.card { background: var(--surface); }'),
    clean: styled('.card { flex: 1; }'),
  },
  {
    rule: 'icon',
    path: COMPONENT,
    drawn: '<svg viewBox="0 0 16 16"><path d="M2 2l12 12" /></svg>\n',
    clean: '<Glyph icon={Check} />\n',
  },
  { rule: 'icon', path: COMPONENT, drawn: '<span class="tick">✓</span>\n', clean: '<span class="tick">Done</span>\n' },
  {
    rule: 'icon',
    path: 'apps/desktop/src/lib/somewhere/src/marks.ts',
    drawn: "export const MARK = 'M2 2l12 12'\n",
    clean: "export const MARK = 'Mark'\n",
  },
  {
    rule: 'server',
    path: SERVER,
    drawn: 'export const page = () => `<p style="color: #333; padding: 10px">hi</p>`\n',
    clean: 'export const page = () => `<p class="note">hi</p>`\n',
  },
  {
    rule: 'new-style',
    path: COMPONENT,
    drawn: styled('p { color: var(--text); }'),
    clean: styled('p { flex: 1; }'),
  },
]
const rulesOf = (path: string, text: string) => new Set(scanText(path, text).map((one) => one.rule))

describe('the ratchet reads each rule', () => {
  test('every rule has a sample', () => {
    const sampled = new Set(SAMPLES.map((one) => one.rule))
    expect(Object.keys(RULES).filter((rule) => !sampled.has(rule as Rule))).toEqual([])
  })
  for (const one of SAMPLES) {
    test(`${one.rule}: ${one.drawn.replace(/\s+/g, ' ').slice(0, 60)}`, () => {
      expect(rulesOf(one.path, one.drawn).has(one.rule)).toBe(true)
      expect(rulesOf(one.path, one.clean).has(one.rule)).toBe(false)
    })
  }
  test('lets the kit draw its own parts', () => {
    const found = rulesOf(KIT_COMPONENT, styled('.card { color: var(--text); }', '<button class="go">Go</button>'))
    expect([...found]).toEqual([])
  })
  test('says where it found what', () => {
    const [hit] = scanText(COMPONENT, styled('p { color: #fff; }'))
    expect(hit).toEqual({ rule: 'colour', line: 3, what: '#fff' })
  })
  test('leaves palettes kept as data alone', () => {
    const [palette = ''] = PALETTES
    expect(scanText(palette, "export const ONE = '#4285f4'\n")).toEqual([])
    expect(scanText('apps/desktop/src/lib/somewhere/src/brands.palette.ts', "export const ONE = '#4285f4'\n")).toEqual(
      [],
    )
  })
  test('each palette on the allowlist is still there', () => {
    expect(PALETTES.filter((path) => !existsSync(join(ROOT, path)))).toEqual([])
  })
})
describe('the ratchet only turns one way', () => {
  test('a file that draws more than its baseline fails', () => {
    expect(compare({ 'a.svelte': { colour: 2 } }, { 'a.svelte': { colour: 1 } }).grown).toHaveLength(1)
  })
  test('a new file that draws at all fails', () => {
    expect(compare({ 'b.svelte': { icon: 1 } }, {}).grown).toEqual([{ path: 'b.svelte', rule: 'icon', now: 1, was: 0 }])
  })
  test('a file that draws less, or is gone, asks for a lower baseline', () => {
    expect(compare({ 'a.svelte': { colour: 1 } }, { 'a.svelte': { colour: 2 } }).shrunk).toHaveLength(1)
    expect(compare({}, { 'gone.svelte': { icon: 1 } }).shrunk).toHaveLength(1)
  })
  test('the baseline is written sorted and without zeros', () => {
    expect(written({ 'b.svelte': { icon: 0 }, 'a.svelte': { radius: 1, colour: 2 } })).toBe(
      '{\n  "a.svelte": {\n    "colour": 2,\n    "radius": 1\n  }\n}\n',
    )
  })
})
describe('the kit and its tokens', () => {
  const { counts, hits } = scanRepo()
  const baseline = readBaseline()
  test('the scan finds the files', () => {
    expect(Object.keys(counts).length).toBeGreaterThan(300)
  })
  test('no file draws more of its own than the baseline holds', () => {
    const { grown } = compare(counts, baseline)
    expect(grown, explain(grown, hits)).toEqual([])
  })
  test('a file that draws less lowers the baseline with it', () => {
    const { shrunk } = compare(counts, baseline)
    const told = shrunk.map((one) => `${one.path}: ${one.rule} ${String(one.now)}, baseline ${String(one.was)}`)
    expect(told, `Lower the baseline: node scripts/kit-ratchet.ts --write\n${told.join('\n')}`).toEqual([])
  })
})
