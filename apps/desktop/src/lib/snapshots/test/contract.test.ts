import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { DEFAULT_DAYS, KEEP_DAYS, SNAPSHOT_MINUTES } from '../src/api'

const HERE = join(import.meta.dirname, '..')
const SRC = join(HERE, 'src')
function sources(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.(ts|svelte)$/.test(name) && !name.includes('.test.') ? [path] : []
  })
}
describe('the module stands on its own', () => {
  test('imports nothing at all, so the web backend reads the rules without the recovery store', () => {
    const imports = sources(SRC).flatMap((file) => [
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
