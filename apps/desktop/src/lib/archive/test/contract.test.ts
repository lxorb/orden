import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

const HERE = join(import.meta.dirname, '..')
const SRC = join(HERE, 'src')
describe('the archive of a space', () => {
  test('the api holds nothing statically and leaves the list and the archiving behind doors', () => {
    const api = readFileSync(join(SRC, 'api.ts'), 'utf8')
    const statics = [...api.matchAll(/^export \{[^}]*\} from '\.\/([A-Za-z.-]+)'/gm)].map((found) => found[1])
    expect(statics).toEqual([])
    expect(api).toMatch(/import\('\.\/Archive\.svelte'\)/)
    expect(api).not.toMatch(/ArchivedStrip/)
    expect(api).toMatch(/import\('\.\/archiving'\)/)
  })
})
