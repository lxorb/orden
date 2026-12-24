import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { code, walk } from '../../../../test/files'
import { HANDOFF_PATH, isEmpty, isHandoff, LEGACY_WEBS, WEB } from '../src/api'

const HERE = join(import.meta.dirname, '..')
const SRC = join(HERE, 'src')
describe('the module stands on its own', () => {
  test('reaches no app module but the platform and the stores of the browser', () => {
    const reached = walk(SRC, code).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/from '\.\.\/\.\.\/([a-z-]+)\/src\/api'/g)].map((found) => found[1]),
    )
    expect([...new Set(reached)].sort()).toEqual(['held-database', 'platform'])
  })
})
describe('the notes handed over from the old address', () => {
  test('a handoff is what the app sent, and nothing else', () => {
    expect(isHandoff({ kind: 'orden-handoff', databases: [], local: [] })).toBe(true)
    expect(isHandoff({ kind: 'other', databases: [], local: [] })).toBe(false)
    expect(isHandoff(null)).toBe(false)
  })
  test('a handoff with no keys and no rows holds nothing', () => {
    expect(isEmpty({ kind: 'orden-handoff', databases: [], local: [] })).toBe(true)
    expect(isEmpty({ kind: 'orden-handoff', databases: [], local: [['a', 'b']] })).toBe(false)
  })
  test('the old address asks the new one over a path of its own', () => {
    expect(WEB).toMatch(/^https:\/\//)
    for (const one of LEGACY_WEBS) expect(one).toMatch(/^https:\/\//)
    expect(LEGACY_WEBS).not.toContain(WEB)
    expect(HANDOFF_PATH.startsWith('/')).toBe(true)
  })
  test('the app at app.orden.so takes notes over from orden.so first, then from nibeditor.com', () => {
    expect(WEB).toBe('https://app.orden.so')
    expect(LEGACY_WEBS).toEqual(['https://orden.so', 'https://nibeditor.com'])
    for (const one of LEGACY_WEBS) expect(new URL(one).origin).toBe(one)
  })
})
