import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

const LIB = fileURLToPath(new URL('../..', import.meta.url))
function svelteFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return svelteFiles(path)
    return name.endsWith('.svelte') ? [path] : []
  })
}
const FILES = svelteFiles(LIB).map((path) => ({
  path: path.slice(LIB.length),
  source: readFileSync(path, 'utf8'),
}))
const PANES = FILES.filter((one) => /\borden-setting\b|<(\w+)?Setting\b/.test(one.source))
const ROWS = PANES.filter((one) => !one.path.startsWith('views/'))
const styleOf = (source: string) => /<style>([\s\S]*)<\/style>/.exec(source)?.[1] ?? ''
const NOT_VALUES = [
  /placeholder="Search (settings|shortcuts|commands|recently deleted)"/,
  /class="title"/,
  /class="[^"]*\borden-title-field\b/,
  /rows="12"/,
  /class="slider orden-slider"/,
  /placeholder="Add people by email"/,
]
describe('a setting', () => {
  test('is read in components that draw rows at all', () => {
    expect(PANES.map((one) => one.path)).toEqual(
      expect.arrayContaining([
        'settings/src/SettingsPanel.svelte',
        'accounts-ui/src/ProfileRows.svelte',
        'accounts-ui/src/Security.svelte',
        'ai-sidebar/src/AiPane.svelte',
      ]),
    )
  })
  test('draws no field of its own', () => {
    const own = PANES.filter(({ source }) => /class="[^"]*\binline\b|\.inline\b/.test(source))
    expect(own.map((one) => one.path)).toEqual([])
  })
  test('that is pressed or typed into as a whole row is the one of the kit', () => {
    const own = PANES.filter(({ path }) => !path.startsWith('ui-controls/')).filter(({ source }) =>
      /<label\b[^>]*\borden-setting\b|class="orden-setting [^"]*\bpressable\b|class:pressable\b/.test(source),
    )
    expect(own.map((one) => one.path)).toEqual([])
  })
  test('puts its value in the one column, not at a width of its own', () => {
    const widths = PANES.flatMap(({ path, source }) =>
      [...styleOf(source).matchAll(/(?<![-\w])(min-)?width:\s*1[24]rem/g)].map((hit) => `${path}: ${hit[0]}`),
    )
    expect(widths).toEqual(['settings/src/SettingsPanel.svelte: min-width: 12rem'])
  })
  test('types into the value box', () => {
    const bare = PANES.flatMap(({ path, source }) =>
      [...source.matchAll(/<(input|textarea)\b([^>]*?)\/?>/g)]
        .map((hit) => hit[2] ?? '')
        .filter((tag) => !/class="[^"]*\borden-field\b/.test(tag))
        .filter((tag) => !/type="(checkbox|range|color|file|hidden|radio)"/.test(tag))
        .filter((tag) => !NOT_VALUES.some((reason) => reason.test(tag)))
        .map((tag) => `${path}: ${tag.trim().split(/\s+/).slice(0, 3).join(' ')}`),
    )
    expect(bare).toEqual([])
  })
  test('writes many lines under its name, across the whole row (lxorb/orden-issues#1940)', () => {
    const STACKED = 'ui-controls/src/TextSetting.svelte'
    const own = [...new Set([...PANES, ...FILES.filter((one) => one.path.startsWith('settings/'))])]
      .filter((one) => one.path !== STACKED)
      .filter((one) => /<textarea\b/.test(one.source.replace(/<EditSheet\b[\s\S]*?<\/EditSheet>/g, '')))
      .map((one) => one.path)
    expect(own).toEqual([])
  })
})
const SHARED = /\b(orden-chip|orden-button|orden-action|orden-glyph|orden-tag|orden-row|orden-setting)\b/
const OWN: Record<string, RegExp> = {
  'ui-controls/src/Swatches.svelte': /class="swatch/,
  'settings/src/SettingsPanel.svelte': /class="(thumb|key|link)"/,
  'settings/src/AskSettings.svelte': /class="(row|link)"/,
  '*': /role="(radio|tab)"/,
  'web-tab/src/ExtensionRows.svelte': /class="name"/,
  'accounts-ui/src/MemberRows.svelte': /class="name more"/,
  'terminal/src/remote/RemotePane.svelte': /class="open"/,
  'pass-ui/src/SettingsImport.svelte': /class="source"/,
}
function buttons(source: string): string[] {
  return [...source.matchAll(/<button\b([^>]*?)>/g)].map((hit) => (hit[1] ?? '').replace(/\s+/g, ' '))
}
describe('a button in Settings', () => {
  test('is read in the panes that draw rows', () => {
    expect(ROWS.map((one) => one.path)).toEqual(
      expect.arrayContaining([
        'settings/src/SettingsPanel.svelte',
        'import/src/MigrateRows.svelte',
        'ai-sidebar/src/AiPane.svelte',
      ]),
    )
  })
  test("is one of the app's own", () => {
    const own = ROWS.flatMap(({ path, source }) =>
      buttons(source)
        .filter((tag) => !SHARED.test(tag))
        .filter((tag) => !OWN['*']?.test(tag) && !OWN[path]?.test(tag))
        .map((tag) => `${path}: ${tag.trim().slice(0, 60)}`),
    )
    expect(own).toEqual([])
  })
  test('at the end of a row is never a dialog’s soft button', () => {
    const soft = ROWS.filter(({ source }) => source.includes('orden-button is-quiet is-soft'))
    expect(soft.map((one) => one.path)).toEqual([])
  })
})
describe('a row in Settings', () => {
  test('keeps its explanation behind its ?, never as a line of text under its name', () => {
    const inline = ROWS.flatMap(({ path, source }) =>
      [...source.matchAll(/<(small|p)\b[^>]*>\s*\{[^}]*\b(why|hint)\b[^}]*\}/g)].map((hit) => `${path}: ${hit[0]}`),
    )
    expect(inline).toEqual([])
  })
})
const SETTINGS =
  /^((SettingsPanel|SyncPane|Security|RecentlyDeleted)\.svelte|(people\/ProfileRows|import\/src\/MigrateRows|web-tab\/src\/ExtensionRows|ai-sidebar\/src\/AiPane)\.svelte|(settings|access|agents\/settings|online|remote)\/.+)$/
describe('an on/off control in Settings', () => {
  test('is the shared switch, never one drawn by hand', () => {
    const files = FILES.filter((one) => SETTINGS.test(one.path))
    expect(files.map((one) => one.path)).toEqual(
      expect.arrayContaining(['settings/src/SettingsPanel.svelte', 'web-tab/src/ExtensionRows.svelte']),
    )
    const own = files.filter(({ source }) => /orden-switch|role="switch"/.test(source)).map((one) => one.path)
    expect(own).toEqual([])
  })
})
