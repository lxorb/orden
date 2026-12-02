import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { entryOf, ORDEN_APPS } from '../app-build'

const APP = join(import.meta.dirname, '..')
const LIB = join(APP, 'src', 'lib')
const read = (...parts: string[]) => readFileSync(join(...parts), 'utf8')
const OWN = ORDEN_APPS.filter((app) => entryOf(app) !== 'index.html')
function entry(app: string): string {
  const page = read(APP, entryOf(app as (typeof ORDEN_APPS)[number]))
  const script = /<script type="module" src="\/([^"]+)"/.exec(page)?.[1] ?? ''
  return read(APP, script)
}
describe('the look that follows the account in every app (lxorb/orden-issues#1886)', () => {
  test('Todo, Chat and Track are the apps with their own page', () => {
    expect(OWN).toEqual(['todo', 'chat', 'track'])
  })
  test.each(OWN)('%s follows it from its entry, right as its theme starts', (app) => {
    const text = entry(app)
    expect(text).toContain("import { followAccountLook } from './lib/look-sync/src/api'")
    expect(text).toMatch(/^theme\.init\(\)\nvoid followAccountLook\(\)$/m)
  })
  test('Notes and the desktop follow it through the same sync', () => {
    expect(read(LIB, 'start.ts')).toContain("import('./theme-looks/src/api').then((one) => one.syncLook())")
    expect(read(LIB, 'theme-looks', 'src', 'gallery', 'synced.ts')).toContain(
      "import { syncLook as followAccount } from '../../../look-sync/src/api'",
    )
  })
})
