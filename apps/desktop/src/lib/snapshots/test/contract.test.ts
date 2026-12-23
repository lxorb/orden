import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { code, walk } from '../../../../test/files'
import { DEFAULT_DAYS, KEEP_DAYS, SNAPSHOT_MINUTES } from '../src/api'

const HERE = join(import.meta.dirname, '..')
const SRC = join(HERE, 'src')
describe('the module stands on its own', () => {
  test('imports nothing at all, so the web backend reads the rules without the recovery store', () => {
    const imports = walk(SRC, code).flatMap((file) => [
      ...readFileSync(file, 'utf8').matchAll(/^import .* from '([^']+)'/gm),
    ])
    expect(imports.map((found) => found[1])).toEqual([])
  })
})
describe('the snapshots kept of a note', () => {
  test('are taken every few minutes and kept for some days', () => {
    expect(SNAPSHOT_MINUTES).toContain(0)
    expect(KEEP_DAYS).toContain(DEFAULT_DAYS)
  })
})
