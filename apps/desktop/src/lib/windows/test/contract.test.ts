import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

const { LongList, windowDocuments } = await import('../src/api')
const SRC = join(import.meta.dirname, '../src')
describe('the module stands on its own', () => {
  test('no file under src imports anything of the app but the crate', () => {
    const reaching = readdirSync(SRC)
      .filter((name) => /\.(ts|svelte)$/.test(name) && !name.includes('.test.'))
      .flatMap((name) =>
        [...readFileSync(join(SRC, name), 'utf8').matchAll(/(?:from |import\()'([^']*)'/g)]
          .map((found) => found[1] ?? '')
          .filter((specifier) => !/^(\.|@tauri-apps|svelte)\//.test(specifier))
          .map((specifier) => `${name}: ${specifier}`),
      )
    expect(reaching).toEqual(['api.ts: ../../crate/src/api'])
  })
})
describe('a long list', () => {
  test('draws only the first of its rows until it is measured', () => {
    const items = Array.from({ length: 1000 }, (_, at) => at)
    const long = new LongList({ items: () => items, key: String, height: () => 20 })
    expect(long.heights.total).toBe(20_000)
    expect([long.drawn[0]?.item, long.drawn.length]).toEqual([0, 47])
  })
})
describe('the document a window shows', () => {
  test('is the app with nothing open, and the note with its path on a Mac', async () => {
    const { windowDocument } = await windowDocuments()
    expect(windowDocument(null, true)).toEqual({ title: 'Orden', edited: false, path: null })
    expect(windowDocument({ shown: 'Plan', path: '/n/Plan.md', draft: true }, true)).toEqual({
      title: 'Plan',
      edited: true,
      path: '/n/Plan.md',
    })
    expect(windowDocument({ shown: 'Plan', path: '/n/Plan.md' }, false).title).toBe('Plan - Orden')
  })
})
