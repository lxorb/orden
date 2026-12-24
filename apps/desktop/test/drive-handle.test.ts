import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

const APP = readFileSync(join(import.meta.dirname, '../src/App.svelte'), 'utf8')
const CONFIG = readFileSync(join(import.meta.dirname, '../vite.config.ts'), 'utf8')
const LATER = readFileSync(join(import.meta.dirname, '../src/lib/later.ts'), 'utf8')
describe('the handle a drive reads the app through', () => {
  test('it is behind the constant that says a build may be driven', () => {
    expect(APP).toContain('if (__DRIVEABLE__)')
    expect(APP.indexOf('if (__DRIVEABLE__)')).toBeLessThan(APP.indexOf('ordenApp: {'))
    expect(APP).not.toContain('if (import.meta.env.DEV)')
  })
  test('and that constant is false in a release', () => {
    const said = /__DRIVEABLE__:\s*JSON\.stringify\(([\s\S]*?)\),?\s*\}/u.exec(CONFIG)?.[1] ?? ''
    const ways = said
      .replace(/,\s*$/u, '')
      .split('||')
      .map((one) => one.replace(/\s+/gu, ' ').trim())
    expect(ways.length).toBeGreaterThan(0)
    for (const way of ways) {
      expect(["command === 'serve'", "mode === 'drive'", "mode === 'development'"]).toContain(way)
    }
  })
  test('a build that may be driven sends no usage and no crash reports to the real server', () => {
    expect(LATER).toContain('const reporting = !import.meta.env.DEV && !__DRIVEABLE__')
    expect(LATER).toContain('one.watchUsage(reporting)')
    expect(LATER).toContain('one.watchCrashes(reporting)')
    expect(LATER.match(/\.watch(Usage|Crashes)\(/gu)).toHaveLength(2)
  })
})
