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
  type Rule,
} from '../../../scripts/kit-ratchet'

const COMPONENT = 'apps/desktop/src/lib/somewhere/src/Part.svelte'
const KIT_COMPONENT = 'apps/desktop/src/lib/ui-kit/src/Part.svelte'
const SERVER = 'services/sync/src/sync-server-somewhere/src/page.ts'
const styled = (css: string, markup = '<p>x</p>') => `${markup}\n<style>\n  ${css}\n</style>\n`
const DRAWN: [Rule, string, string][] = [
  ['colour', styled('p { color: #fff; }'), styled('p { color: var(--text); }')],
  ['colour', styled('p { border: 1px solid white; }'), styled('p { border: 1px solid var(--line); }')],
  ['font', styled('p { font-size: 13px; }'), styled('p { font-size: var(--font-small); }')],
  ['font', styled('p { font-weight: 700; }'), styled('p { font-weight: var(--weight-strong); }')],
  ['radius', styled('p { border-radius: 6px; }'), styled('p { border-radius: 50%; }')],
  [
    'shadow',
    styled('p { box-shadow: 0 4px 12px rgb(0 0 0 / 0.2); }'),
    styled('p { box-shadow: 0 0 0 1px var(--line); }'),
  ],
  [
    'motion',
    styled('p { transition: opacity 0.2s ease; }'),
    styled('p { transition: opacity var(--dur-fast) var(--ease-out); }'),
  ],
  ['spacing', styled('p { padding: 6px; }'), styled('p { padding: var(--space-2) 0 1px auto; }')],
  ['spacing', '<p style="margin-top: 3px">x</p>', '<p style="margin-top: 0">x</p>'],
  ['fallback', styled('p { gap: var(--space-2, 8px); }'), styled('p { gap: var(--space-2, var(--space-1)); }')],
  [
    'keyframes',
    styled('@keyframes spin { to { transform: rotate(1turn); } }'),
    styled('p { animation: var(--spin); }'),
  ],
  ['hand-made', '<button class="go">Go</button>', '<button class="orden-button is-quiet">Go</button>'],
  ['hand-made', '<div role="listbox"></div>', '<div role="list"></div>'],
  ['kit-restyle', styled('.list :global(.orden-row) { height: 40px; }'), styled('.list { height: 40px; }')],
  ['kit-name', styled('.card { background: var(--surface); }'), styled('.card { flex: 1; }')],
  ['icon', '<svg viewBox="0 0 16 16"><path d="M2 2l12 12" /></svg>', '<Glyph icon={Check} />'],
  ['icon', '<span class="tick">✓</span>', '<span class="tick">Done</span>'],
  ['new-style', styled('p { color: var(--text); }'), styled('p { flex: 1; }')],
]
const SAMPLES: [Rule, string, string, string][] = [
  ...DRAWN.map(([rule, drawn, clean]): [Rule, string, string, string] => [rule, COMPONENT, drawn, clean]),
  ['icon', 'apps/desktop/src/lib/somewhere/src/marks.ts', "const MARK = 'M2 2l12 12'", "const MARK = 'Mark'"],
  [
    'server',
    SERVER,
    'const page = `<p style="color: #333; padding: 10px">hi</p>`',
    'const page = `<p class="note">hi</p>`',
  ],
]
const rulesOf = (path: string, text: string) => new Set(scanText(path, text).map((one) => one.rule))

describe('the ratchet', () => {
  test('counts what each rule names, and not what the kit offers for it', () => {
    expect([...new Set(SAMPLES.map(([rule]) => rule))].sort()).toEqual(Object.keys(RULES).sort())
    for (const [rule, path, drawn, clean] of SAMPLES) {
      expect(rulesOf(path, drawn).has(rule), `${rule}: ${drawn}`).toBe(true)
      expect(rulesOf(path, clean).has(rule), `${rule}: ${clean}`).toBe(false)
    }
    expect(scanText(COMPONENT, styled('p { color: #fff; }'))[0]).toEqual({ rule: 'colour', line: 3, what: '#fff' })
  })
  test('lets the kit draw its own parts and palettes keep their colours', () => {
    const own = styled('.card { color: var(--text); }', '<button class="go">Go</button>')
    expect(scanText(KIT_COMPONENT, own)).toEqual([])
    for (const path of [PALETTES[0]!, 'apps/desktop/src/lib/somewhere/src/brands.palette.ts'])
      expect(scanText(path, "export const ONE = '#4285f4'\n")).toEqual([])
    expect(PALETTES.filter((path) => !existsSync(join(ROOT, path)))).toEqual([])
  })
  test('fails a file that draws more, new ones included, and asks for a lower baseline where one draws less', () => {
    expect(compare({ 'a.svelte': { colour: 2 } }, { 'a.svelte': { colour: 1 } }).grown).toHaveLength(1)
    expect(compare({ 'b.svelte': { icon: 1 } }, {}).grown).toEqual([{ path: 'b.svelte', rule: 'icon', now: 1, was: 0 }])
    expect(compare({ 'a.svelte': { colour: 1 } }, { 'a.svelte': { colour: 2 } }).shrunk).toHaveLength(1)
    expect(compare({}, { 'gone.svelte': { icon: 1 } }).shrunk).toHaveLength(1)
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
