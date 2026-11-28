import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { ICON_SET_IDS, iconSetDefines, iconSetFlag, iconSets, ORDEN_APPS } from '../app-build'
import listed from '../icon-sets.json'
import budgets from '../phone-budgets.json'
import { ICON_SETS } from '../src/lib/icons/src/api'

const APP = join(import.meta.dirname, '..')
const read = (...parts: string[]) => readFileSync(join(APP, ...parts), 'utf8')
describe('the icon sets an app is built with (#2286)', () => {
  test('are every set unless icon-sets.json lists fewer, and the list names only apps and sets there are', () => {
    expect(ICON_SETS.map((one) => one.id)).toEqual([...ICON_SET_IDS])
    for (const [app, sets] of Object.entries(listed)) {
      expect(ORDEN_APPS, app).toContain(app)
      expect(app).not.toBe('orden')
      for (const id of sets) expect(ICON_SET_IDS, `${app} ${id}`).toContain(id)
      expect(new Set(sets).size, app).toBe(sets.length)
    }
    expect(iconSets('orden')).toEqual(ICON_SET_IDS)
    expect(iconSets('chat')).toEqual(['emoji'])
  })
  test('reach the build as one flag a set, which the page reads where it lists its sets', () => {
    expect(iconSetDefines('chat')).toEqual({
      '__ORDEN_ICON_SETS__.lucide': 'false',
      '__ORDEN_ICON_SETS__.emoji': 'true',
      '__ORDEN_ICON_SETS__.flatColorIcons': 'false',
      '__ORDEN_ICON_SETS__.fluentEmojiHighContrast': 'false',
      '__ORDEN_ICON_SETS__.site': 'false',
      '__ORDEN_ICON_SETS__.simpleIcons': 'false',
    })
    expect(new Set(Object.values(iconSetDefines('orden')))).toEqual(new Set(['true']))
    const table = read('src', 'lib', 'icons', 'src', 'icon-sets.ts')
    const declared = read('src', 'env.d.ts')
    for (const id of ICON_SET_IDS) {
      expect(table, id).toContain(`...(__ORDEN_ICON_SETS__.${iconSetFlag(id)}`)
      expect(declared, id).toContain(`readonly ${iconSetFlag(id)}: boolean`)
    }
    for (const config of ['vite.config.ts', 'vitest.config.ts'])
      expect(read(config), config).toContain('...iconSetDefines(')
  })
  test('are checked in every build the module guard makes, with what each set brings, and Orden Chat has a weight', () => {
    const guard = read('..', '..', 'scripts', 'app-modules.mjs')
    const data = guard.slice(
      guard.indexOf('export const ICON_SET_DATA = {'),
      guard.indexOf('export async function check'),
    )
    for (const id of ICON_SET_IDS) expect(data, id).toMatch(new RegExp(`\\n  '?${id}'?: \\[`))
    expect(guard).toContain("readFileSync(join(DESKTOP, 'icon-sets.json')")
    expect(guard).toContain('icon set, which icon-sets.json does not list for it')
    expect(guard).toContain('judge(BUDGETS, app, { webBytes: bytes })')
    const chat = (budgets as Record<string, Record<string, { most?: number }>>).chat
    expect(chat?.webBytes?.most).toBeLessThan(10_000_000)
  })
  test('count the Lucide library as the lucide set, not the single icons an app imports by name', () => {
    const guard = read('..', '..', 'scripts', 'app-modules.mjs')
    const lucide = /\n {2}lucide: \[([^\]]*)\]/.exec(guard)?.[1] ?? ''
    expect(lucide).toContain("'/lucide/dist/esm/lucide.mjs'")
    expect(lucide).toContain("'/lucide/dist/esm/iconsAndAliases.mjs'")
    expect(lucide).not.toContain("'/lucide/dist/esm/icons/")
    expect(lucide).not.toContain('@lucide')
  })
})
