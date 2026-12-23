import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { edits } from './diff'
import type { Edit } from './merge3'

function applied(old: string, list: readonly Edit[]): string {
  let out = ''
  let at = 0
  for (const edit of list) {
    expect(edit.from).toBeGreaterThanOrEqual(at)
    out += old.slice(at, edit.from) + edit.insert
    at = edit.to
  }
  return out + old.slice(at)
}
const line = fc
  .tuple(
    fc.constantFrom('- [ ] ', '- ', '', '# '),
    fc.array(fc.constantFrom('alpha', 'beta', 'milk', 'rent', 'a', 'x', 'é', '😀', ''), {
      maxLength: 4,
    }),
  )
  .map(([mark, words]) => `${mark}${words.join(' ')}\n`)
const text = fc.array(line, { maxLength: 8 }).map((lines) => lines.join(''))
describe('edits', () => {
  test('property: either reading, applied in order, makes the new text', () => {
    fc.assert(
      fc.property(text, text, (old, now) => {
        expect(applied(old, edits(old, now, 'semantic'))).toBe(now)
        expect(applied(old, edits(old, now, 'operations'))).toBe(now)
      }),
      { numRuns: 1000 },
    )
  })
  test('property: so does either reading of a long note, whatever is said over and over in it, moved or cut', () => {
    const row = fc.constantFrom('', 'a', 'b', '- [ ] milk', '- [x] milk', '| 1 | 😀 |', 'é')
    const rows = fc.array(row, { minLength: 900, maxLength: 2500, size: 'max' })
    const moves = fc.array(fc.tuple(fc.nat(2500), fc.nat(1500), fc.nat(2500), row), { maxLength: 12 })
    fc.assert(
      fc.property(
        rows,
        moves,
        fc.constantFrom('\n', '\r\n'),
        fc.constantFrom(1, 2, 5_000),
        fc.nat(9),
        (list, moved, end, own, cut) => {
          const before = list.map((one, at) => (at % own ? one : `${one} ${at}`))
          const after = cut ? [...before] : []
          for (const [from, length, to, more] of moved) after.splice(to, 0, ...after.splice(from, length), more)
          const [old, now] = [before.join(end), after.join(end)]
          for (const [one, other] of [
            [old, now],
            [now, old],
          ] as const) {
            expect(applied(one, edits(one, other, 'semantic')) === other).toBe(true)
            expect(applied(one, edits(one, other, 'operations')) === other).toBe(true)
          }
        },
      ),
      { numRuns: 15 },
    )
  })
  test('a line added above another is added between lines, not inside one', () => {
    expect(edits('- call Ann\n', '- L call Ann z\n- call Ann\n', 'semantic')).toEqual([
      { from: 0, to: 0, insert: '- L call Ann z\n' },
    ])
  })
})
