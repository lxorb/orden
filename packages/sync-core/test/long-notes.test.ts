import fc from 'fast-check'
import { describe, expect, test, vi } from 'vitest'
import { mergedOn } from '../src/api'

const noteOf = (lines: number) => Array.from({ length: lines }, (_, at) => `line ${at} of the note`)
const textOf = (lines: readonly string[]) => `${lines.join('\n')}\n`
describe('a long note', () => {
  test('property: takes every change once, whichever side made it, or both', () => {
    const row = fc.constantFrom('', '', 'a', '- [ ] ', '| 1 | 😀 |')
    const rows = fc.array(row, { minLength: 100, maxLength: 200, size: 'max' })
    const change = fc.tuple(fc.nat(200), fc.nat(2), fc.array(row, { maxLength: 1 }))
    const half = fc.tuple(rows, fc.array(change, { minLength: 20, maxLength: 40, size: 'max' }))
    fc.assert(
      fc.property(half, half, fc.boolean(), ([top, topChanges], [end, endChanges], repeats) => {
        const named = (list: readonly string[], name: string) =>
          repeats ? list : list.map((text, at) => `${text}${name} ${at}`)
        const changed = (list: readonly string[], changes: typeof topChanges, name: string) => {
          const out = [...list]
          for (const [i, [at, gone, come]] of changes.entries()) out.splice(at, gone, ...named(come, `${name} ${i}`))
          return out
        }
        const [first, second] = [named(top, 'top'), named(end, 'end')]
        const [firstNow, secondNow] = [changed(first, topChanges, 'mine'), changed(second, endChanges, 'theirs')]
        const base = textOf([...first, 'between', ...second])
        const both = textOf([...firstNow, 'between', ...secondNow])
        expect(mergedOn(base, both, both)).toBe(both)
        if (repeats) return
        const [mine, theirs] = [
          [...firstNow, 'between', ...second],
          [...first, 'between', ...secondNow],
        ].map(textOf)
        expect(mergedOn(base, mine ?? '', theirs ?? '')).toBe(both)
        expect(mergedOn(base, theirs ?? '', mine ?? '')).toBe(both)
      }),
    )
  })
  test('is compared to its end when a search reaches its limit', () => {
    const lines = noteOf(70_000).map((line) => `${line}\n`)
    const mine = textOf(lines.map((line, at) => (at % 4 ? line : `${line}\n`)))
    const wrote = (text: string) => text.replace('line 50002 of', 'line 50002 theirs of')
    expect(mergedOn(textOf(lines), mine, wrote(textOf(lines))) === wrote(mine)).toBe(true)
  })
  test('keeps a change in its row of a table when thousands of rows are pasted', () => {
    const base = Array.from({ length: 3_000 }, (_, at) => `| ${(at * at) % 7} | ${(at * at) % 11} |`)
    const paste = Array.from({ length: 20_000 }, (_, at) => (at % 3 ? `new ${at}` : (base[(at * 31) % 3_000] ?? '')))
    const longer = [...base.slice(0, 50), ...paste, ...base.slice(50), 'last']
    const wrote = (lines: readonly string[], at: number) => textOf(lines.map((line, i) => (i === at ? 'theirs' : line)))
    expect(mergedOn(textOf(base), textOf(longer), wrote(base, 1_500)) === wrote(longer, 21_500)).toBe(true)
  })
  test('takes no longer a search than a shorter one does', () => {
    const reaches = vi.spyOn(Int32Array.prototype, 'fill')
    const steps = (lines: number) => {
      reaches.mockClear()
      const note = noteOf(lines)
      const sorted = note.map((_, at) => note[(at * 7_919) % lines] ?? '')
      mergedOn(textOf(note), textOf(sorted), textOf([...note, 'theirs']))
      return reaches.mock.contexts.reduce<number>((sum, reach) => sum + (reach as Int32Array).length ** 2, 0)
    }
    expect(steps(50_000)).toBeLessThan(steps(10_000) * 2)
  })
  test('wrapped anew by both looks through lists by its length', () => {
    const looks = (['filter', 'some'] as const).map((name) => vi.spyOn(Array.prototype, name))
    const steps = (size: number) => {
      const words = Array.from({ length: size }, (_, at) => `word${at}`)
      const wrapped = (width: number) =>
        textOf(words.flatMap((_, at) => (at % width ? [] : [words.slice(at, at + width).join(' ')])))
      const texts = [wrapped(10), wrapped(7), wrapped(13)] as const
      for (const look of looks) look.mockClear()
      mergedOn(...texts)
      const lists = looks.flatMap(({ mock }) => mock.contexts as unknown[][])
      return lists.reduce((sum, list) => sum + list.length, 0)
    }
    const [short, long] = [steps(1_000), steps(2_000)]
    for (const look of looks) look.mockRestore()
    expect(long).toBeLessThan(short * 2.5)
  })
})
