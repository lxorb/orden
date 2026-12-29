import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { tabSurfaces } from '../../surfaces/src/api'
import { TAB_KINDS } from '../../tab-kinds/src/api'

const SOURCE = readFileSync(join(import.meta.dirname, './Pane.svelte'), 'utf8')
const SURFACES = [...SOURCE.matchAll(/\{#await ([\w.]+)\(\) then \w+\}([\s\S]*?)\{\/await\}/g)]
describe('a surface a pane is filled with', () => {
  test('offers a retry where it could not be fetched, rather than a blank pane', () => {
    expect(SURFACES.map(([, door]) => door)).toEqual(expect.arrayContaining(['load', 'tabSurfaces.graph']))
    for (const [, door, body] of SURFACES) {
      expect(body, door).toMatch(/\{:catch\}\s*<Unloaded \/>/)
    }
  })
})
const OWN_SURFACES = (Object.keys(TAB_KINDS) as (keyof typeof TAB_KINDS)[]).filter((kind) => kind in tabSurfaces)
describe('a kind with a surface of its own', () => {
  test('is not the editor, so a note dropped in its middle is not taken as a link', () => {
    expect(OWN_SURFACES).toContain('channel')
    for (const kind of OWN_SURFACES) expect(TAB_KINDS[kind].editor, kind).toBe(false)
    expect(SOURCE).toMatch(/const writing = \$derived\(!!tab && TAB_KINDS\[tab\.kind\]\.editor/)
    expect(SOURCE).toMatch(/const keepsMiddle = \$derived\(\s*ownSurface \|\| \(writing &&/)
  })
  test("has no editor's find bar drawn over it", () => {
    expect(TAB_KINDS.channel.editor).toBe(false)
    expect(SOURCE).toContain('<Door open={finding} load={() => findBar()} loud>')
    expect(SOURCE).toMatch(/const place = \$derived\(writing && view/)
    expect(SOURCE).toContain('const finding = $derived(place !== null && findingIn?.place === place)')
  })
})
describe('a protected tab', () => {
  test('is drawn as its lock before any surface or the editor', () => {
    const chain = SOURCE.slice(SOURCE.indexOf('{#if tab && behind && locked}'))
    expect(chain.length).toBeLessThan(SOURCE.length)
    for (const [, door] of SURFACES) {
      expect(chain.indexOf(`${door}()`), door).toBeGreaterThan(0)
    }
    expect(chain.indexOf('<Editor')).toBeGreaterThan(0)
    expect(SOURCE).toContain('const locked = $derived(protection.locked(behind))')
  })
  test('is never a column beside an open one, and has no find bar', () => {
    expect(SOURCE).toMatch(
      /filter\(isWordsTab\)\s*\.filter\(\(one\) => !one\.reading && !protection\.locked\(one\.path\)\)/,
    )
    expect(SOURCE).toMatch(/const writing = \$derived\([^)]*&& !locked\)/)
  })
})
describe('a column of a stacked pane', () => {
  test('is the active tab once anything in it takes focus, so keys and menus act on it', () => {
    expect(SOURCE).toMatch(
      /<section\s+class="column"\s+class:is-active=\{[^}]*\}\s+onfocusin=\{\(\) => takeColumn\(one\.id\)\}\s*>/,
    )
    expect(SOURCE).toMatch(
      /function takeColumn\(id: string\) \{\s*if \(id === pane\.activeTabId && inUse\) return\s*workspace\.focusPane\(pane\.id\)\s*workspace\.activate\(id\)/,
    )
  })
})
