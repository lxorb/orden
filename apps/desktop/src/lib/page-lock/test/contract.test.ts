import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

const SRC = join(import.meta.dirname, '..', 'src')
describe('the module stands on its own', () => {
  test("its api is the one read-only state, kept as a key in a note's synced meta", () => {
    const api = readFileSync(join(SRC, 'api.ts'), 'utf8')
    expect(api).toMatch(/export const pageLock = \{/)
    expect(api).toMatch(/export const LOCKED_KEY = 'locked'/)
    expect(api).toMatch(/import\('\.\/Unlocking\.svelte'\)/)
  })
})
