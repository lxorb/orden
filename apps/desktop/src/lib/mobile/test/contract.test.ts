import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { startHanded } from '../src/api'

const SRC = join(import.meta.dirname, '..', 'src')
describe('the module stands on its own', () => {
  test('reaches the import only through its port', () => {
    const reached = readdirSync(SRC)
      .filter((name) => !name.includes('.test.'))
      .filter((name) => /'[./]+\/import\//.test(readFileSync(join(SRC, name), 'utf8')))
    expect(reached).toEqual([])
  })
  test('off the phone, listens for nothing', () => {
    startHanded()()
    expect((globalThis as { __ordenHanded?: unknown }).__ordenHanded).toBeUndefined()
  })
})
