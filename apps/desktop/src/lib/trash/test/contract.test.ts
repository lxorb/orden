import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

const HERE = join(import.meta.dirname, '..')
const SRC = join(HERE, 'src')
describe('the module stands on its own', () => {
  test('the api names the one store and its item', () => {
    const api = readFileSync(join(SRC, 'api.ts'), 'utf8')
    expect(api.trim().split('\n')).toEqual([
      "export { trash, type TrashItem } from './trash.svelte'",
      "export const parts = () => import('./restoring')",
    ])
  })
})
