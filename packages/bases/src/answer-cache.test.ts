import { describe, expect, test } from 'vitest'
import { compileView } from './answer'
import { readBase } from './base-file'
import { contextAt, noteRow } from './fixtures/rows'
import type { Context } from './types'

const link = (target: string) => ({ kind: 'link', target }) as const
const rows = Array.from({ length: 8 }, (_, at) =>
  noteRow(`n${at}.md`, { due: `2026-10-0${at + 1}`, a: link('One'), b: link(at % 2 ? 'Two' : 'one'), n: at }),
)
const baseOf = (filter: string) =>
  readBase(`formulas:\n  f: '${filter}'\nviews:\n  - type: table\n    name: T\n    filters: formula.f\n    order: [formula.f]\n`)
const resolvesTo =
  (path: string) =>
  (target: string): string =>
    target === 'Two' ? path : 'n1.md'
const CONTEXTS: Context[] = [
  contextAt(),
  contextAt({ now: '2026-10-04T23:00:00' }),
  contextAt({ today: '2026-10-06', now: '2026-10-06T10:00:00' }),
  contextAt({ resolve: resolvesTo('n1.md') }),
  contextAt({ resolve: resolvesTo('n2.md') }),
  contextAt({ resolve: resolvesTo('n2.md'), row: (path) => rows.find((row) => row.path === path) }),
  contextAt({ backlinks: () => ['n1.md'] }),
  contextAt({ backlinks: (row) => (row.path === 'n1.md' ? ['n1.md'] : []) }),
  contextAt({ this: noteRow('This.md', { n: 1 }) }),
  contextAt({ this: noteRow('This.md', { n: 2 }) }),
  contextAt({ search: 'true' }),
  contextAt(),
]
describe('what a view keeps between answers', () => {
  test.each([
    'due <= today()',
    'date(due + " 12:00") <= now()',
    'date(due).relative() == "3 days ago"',
    'file.backlinks.length == 1',
    'file["backlinks"].length == 1',
    'file["back" + "links"].length == 1',
    'a == b',
    'list(a).contains(b)',
    'file == "Two"',
    'file == b',
    'b.asFile().properties.n == 1',
    'this.n == n',
  ])('%s answers as a view that kept nothing does', (filter) => {
    const view = compileView(baseOf(filter))
    for (const context of CONTEXTS)
      expect(view.answer(rows, context)).toEqual(compileView(baseOf(filter)).answer(rows, context))
  })
  test('a view of the day keeps its rows while only the clock moves', () => {
    let reads = 0
    const counted = rows.map(
      (row) =>
        new Proxy(row, {
          get: (target, key): unknown => {
            if (key === 'note') reads++
            return Reflect.get(target, key) as unknown
          },
        }),
    )
    const view = compileView(baseOf('due <= today()'))
    view.answer(counted, contextAt())
    expect(reads).toBeGreaterThan(0)
    reads = 0
    view.answer(counted, contextAt({ now: '2026-10-04T10:01:00' }))
    expect(reads).toBe(0)
  })
})
