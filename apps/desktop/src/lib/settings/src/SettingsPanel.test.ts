import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

const SOURCE = readFileSync(join(import.meta.dirname, './SettingsPanel.svelte'), 'utf8')
const RULE = /\.setting \.orden-segmented \{([^}]*)\}/.exec(SOURCE)?.[1]
describe('a segmented setting', () => {
  test('is never narrower than the column its short choices line up in, while the row is wider', () => {
    expect(RULE).toMatch(/min-width:\s*min\(var\(--setting-value\),\s*100%\)/)
  })
  test('and grows to its words rather than holding them to one width', () => {
    expect(RULE).not.toMatch(/(^|[\s;])width:/)
  })
})
describe('the open pane', () => {
  test('is named by a second-level heading over its third-level groups, on a phone as beside the list', () => {
    const named = [...SOURCE.matchAll(/<(h\d)(?: [^>]*)?>\{headOf\(settings\.section\)\}<\/\1>/g)].map((one) => one[1])
    expect(named.length).toBeGreaterThan(1)
    expect(new Set(named)).toEqual(new Set(['h2']))
  })
})
describe('a generated pane', () => {
  test('keys its groups, rows and sides by something no translation can make equal', () => {
    expect(SOURCE.match(/\{#each [^}]*\(\w+\.(label|title)\)\}/g)).toBeNull()
  })
})
describe('a row on a phone', () => {
  const rule = (selector: string) =>
    new RegExp(`\\n  ${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`).exec(SOURCE)?.[1]
  test('is a touch row whichever module draws it, a part of another module as the panel itself', () => {
    expect(rule('.sheet.phone :global(.orden-setting)')).toMatch(/min-height:\s*var\(--touch-row\)/)
    expect(rule('.sheet.phone :global(.orden-setting)')).toMatch(/padding:[^;]*var\(--touch-pad\)/)
    expect(SOURCE).not.toMatch(/\.sheet\.phone \.setting \{/)
  })
  test('is parted from the row before it by a line, in a part as in the panel', () => {
    expect(SOURCE).toContain('.sheet.phone :global(.orden-setting + .orden-setting::before),')
  })
})
describe('a pane', () => {
  const scrollers = [...SOURCE.matchAll(/\n {2}([^\n{}]+) \{([^}]*)\}/g)]
    .filter((one) => /overflow(-y)?:\s*(auto|scroll)/.test(one[2] ?? ''))
    .map((one) => one[1])
  test('scrolls as one page, the list beside it on its own, with no box inside that scrolls', () => {
    expect(scrollers).toEqual(['nav', '.body'])
    expect(SOURCE.match(/data-scrolls/g)).toHaveLength(2)
  })
  test('shows every row of its Shortcuts cards, which are no scroll containers', () => {
    const list = /\n {2}\.shortcut-list \{([^}]*)\}/.exec(SOURCE)?.[1]
    expect(list).toBeDefined()
    expect(list).not.toMatch(/overflow|max-height|flex:\s*1 1 0/)
    expect(SOURCE).toContain('<div class="shortcut-list">')
  })
})
describe('a row that can hold a default', () => {
  const rows = SOURCE.slice(SOURCE.indexOf('{#snippet row('), SOURCE.indexOf('{#snippet defaultBrowser()'))
  const kinds = rows.split(/\{:else if field\.kind === '/).slice(1)
  test('offers its reset on a right-click or a long press, whatever kind of control it is', () => {
    const offering = kinds.filter((one) => one.includes('{@attach offer(field)}')).map((one) => one.split("'")[0])
    expect(new Set(offering)).toEqual(new Set(['switch', 'slider', 'segmented', 'swatches', 'text', 'select']))
    expect(kinds.find((one) => one.startsWith("text'"))?.match(/\{@attach offer\(field\)\}/g)).toHaveLength(2)
  })
  test('and so does every shortcut that can be changed, the preset and each key a terminal shares', () => {
    expect(SOURCE).toContain('{@attach resettable(presetDefault)}')
    expect(SOURCE).toContain('defaultOf(shortcutField(entry), () => rebind.reset(entry.id))')
    expect(SOURCE).toContain('{@attach resettable(() => sharedDefault(keys, row))}')
  })
})
