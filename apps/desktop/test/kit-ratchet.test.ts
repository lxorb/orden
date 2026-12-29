import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { count, PALETTES, PRESSABLE, RULES, scanText, seen, type Rule } from '../../../scripts/ratchets/kit-ratchet'
import { ROOT } from './files'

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
  ['hand-made', '<div role="listbox"></div>', '<div role="listbox" class="orden-layer"></div>'],
  ['hand-made', '<label class="orden-field"></label><input />', '<label class="orden-field"><svg /><input /></label>'],
  ['hand-made', '<input class="orden-field" /><input />', '<input class="orden-field" />'],
  ['hand-made', '<div role="radio"></div>', '<div role="radiogroup"></div>'],
  ['state', styled('p:hover { color: var(--text-strong); }'), styled('p:hover b { color: var(--text-strong); }')],
  ['state', styled('p:is(:focus, :active)::after { scale: 1.1; }'), styled('p:not(:active) { scale: 1.1; }')],
  ['state', styled('p:active { opacity: 0.6; }'), styled('p:active { opacity: var(--near, 0); }')],
  ['state', styled('p:hover { --lit: 1; }'), styled('p:hover { opacity: 1; }')],
  ['kit-restyle', styled('.list :global(.orden-row) { height: 40px; }'), styled('.list { height: 40px; }')],
  ['kit-name', styled('.card { background: var(--surface); }'), styled('.card { flex: 1; }')],
  [
    'kit-copy',
    styled('p { white-space: nowrap; min-width: 0; overflow: hidden; text-overflow: ellipsis; }'),
    styled('p { white-space: nowrap; min-width: 0; overflow: hidden; }', '<p class="orden-one-line">x</p>'),
  ],
  ['copy', '<Tool label="Copy" path={COPY} onpress={go} />', '<CopyButton copy={words} />'],
  [
    'copy',
    '<button class="orden-chip" onclick={go}><Icon icon={Two} />Copy</button>',
    '<button class="orden-row" onclick={go}><Icon icon={Two} />Copy as text</button>',
  ],
  ['copy', "{@render act('Copy', COPY, go)}", "{@render act('Keep', KEEP, go)}"],
  ['icon', '<svg viewBox="0 0 16 16"><path d="M2 2l12 12" /></svg>', '<Glyph icon={Check} />'],
  ['icon', '<span class="tick">✓</span>', '<span class="tick">Done</span>'],
  ['new-style', styled('p { color: var(--text); }'), styled('p { flex: 1; }')],
]
const SAMPLES: [Rule, string, string, string][] = [
  ...DRAWN.map(([rule, drawn, clean]): [Rule, string, string, string] => [rule, COMPONENT, drawn, clean]),
  ['icon', 'apps/desktop/src/lib/somewhere/src/marks.ts', "const MARK = 'M2 2l12 12'", "const MARK = 'Mark'"],
  [
    'kit-restyle',
    'apps/desktop/src/lib/somewhere/src/sheet.ts',
    'const SHEET = `.orden-row { height: 40px; }`',
    "const FENCE = /`{3,}/\nconst row = at.closest('.orden-row')\nconst size = { height: 4 }\nconst WORD = `row`",
  ],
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
    const own = styled('.card { color: var(--text); }', '<input />')
    expect(scanText(KIT_COMPONENT, own)).toEqual([])
    const pressed = styled('.go:hover { color: var(--text); }', '<button class="go">Go</button>')
    expect([...rulesOf(KIT_COMPONENT, pressed)]).toEqual(['state', 'hand-made'])
    for (const path of [PALETTES[0]!, 'apps/desktop/src/lib/somewhere/src/brands.palette.ts'])
      expect(scanText(path, "export const ONE = '#4285f4'\n")).toEqual([])
    expect(PALETTES.filter((path) => !existsSync(join(ROOT, path)))).toEqual([])
  })
  test('lets the page write the task box of a note, and nothing beside it', () => {
    const page = 'packages/markdown/src/index.ts'
    const box = 'const task = `<input ${checked ? \'checked="" \' : \'\'}disabled="" type="checkbox"> `\n'
    const drawnIn = (path: string, text: string) => scanText(path, text).map((one) => one.rule)
    expect(drawnIn(page, box)).toEqual([])
    expect(drawnIn(page, `${box}const go = \`<button>Go</button>\``)).toEqual(['hand-made'])
    expect(drawnIn(page, `${box}const name = \`<input type="text">\``)).toEqual(['hand-made'])
    expect(drawnIn('packages/markdown/src/tasks.ts', box)).toEqual(['hand-made'])
  })
  test('takes for a pressable only what answers both a hover and a press in the kit', () => {
    expect(PRESSABLE).toContain('orden-press')
    expect(PRESSABLE).not.toContain('orden-raise')
    expect(PRESSABLE).not.toContain('orden-over')
    const go = (css: string) =>
      rulesOf(COMPONENT, styled(css, '<button class="orden-press go">Go</button><i class="spin"></i>'))
    expect(go('.go { transition: opacity var(--dur-fast); }').has('state')).toBe(true)
    expect(go('p { color: var(--danger); }').has('state')).toBe(true)
    expect(go('.go { --moves: color var(--dur-fast); }').has('state')).toBe(true)
    expect(
      go('.go { --moves: translate var(--dur-fast); }.spin { transition: rotate var(--dur-fast); }').has('state'),
    ).toBe(false)
    expect(Object.keys(count()).filter((one) => one.endsWith(' state'))).toEqual([])
  })
  test('scans the files, and says where a counted one draws its own and what to take instead', () => {
    const counted = Object.entries(count())
    expect(counted.length).toBeGreaterThan(300)
    const [path, many] = counted.find(([one]) => one.endsWith(' colour'))!
    const [advice, ...places] = seen(path)
    expect(advice).toBe(RULES.colour)
    expect(places).toHaveLength(many)
    expect(places.every((one) => one.startsWith(`${path.slice(0, -' colour'.length)}:`))).toBe(true)
  })
})
