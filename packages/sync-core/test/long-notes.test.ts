import fc from 'fast-check'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { mergedOn } from '../src/api'

const work = vi.hoisted(() => ({ compared: 0, read: 0 }))
vi.mock('diff-match-patch-es', async (original) => {
  const real = await original<typeof import('diff-match-patch-es')>()
  const diffMain: typeof real.diffMain = (old, now, ...rest) => {
    work.compared += old.length * now.length
    return real.diffMain(old, now, ...rest)
  }
  return { ...real, diffMain }
})
vi.mock('@orden/rooms/fold', async (original) => {
  const real = await original<typeof import('@orden/rooms/fold')>()
  const fold: typeof real.fold = (old, now) => {
    work.read += old.length
    return real.fold(old, now)
  }
  return { ...real, fold }
})
beforeEach(() => {
  work.compared = 0
  work.read = 0
})
const noteOf = (lines: number) => Array.from({ length: lines }, (_, at) => `line ${at} of the note`)
const textOf = (lines: readonly string[]) => `${lines.join('\n')}\n`
const changedAt = (lines: readonly string[], every: number, how: (line: string) => string) =>
  lines.map((line, at) => (at % every === 0 ? how(line) : line))
const searches = vi.spyOn(Int32Array.prototype, 'fill')
const compares = (merge: () => string) => {
  work.compared = 0
  searches.mockClear()
  merge()
  return searches.mock.contexts.reduce<number>((sum, at) => sum + (at as Int32Array).length ** 2, work.compared)
}
describe('a long note', () => {
  test('changed at both ends costs what the changes cost, however long it is', () => {
    const merge = (lines: number) => () => {
      const base = textOf(noteOf(lines))
      const out = mergedOn(base, `mine ${base}mine too\n`, `${base.replace('\n', ' theirs\n')}theirs too\n`)
      expect(out).toBe(`mine ${base.replace('\n', ' theirs\n')}mine too\ntheirs too\n`)
      return out
    }
    const short = compares(merge(5_000))
    expect(short).toBeGreaterThan(0)
    expect(compares(merge(50_000))).toBeLessThan(short * 2)
  })
  test('of more lines than there are characters is merged by its lines', () => {
    const lines = noteOf(70_000)
    const mine = changedAt(lines, 7_000, (line) => `${line} mine`)
    const theirs = lines.map((line, at) => (at % 7_000 === 3_500 ? `${line} theirs` : line))
    const both = mine.map((line, at) => (at % 7_000 === 3_500 ? `${line} theirs` : line))
    expect(mergedOn(textOf(lines), textOf(mine), textOf(theirs)) === textOf(both)).toBe(true)
  })
  test('property: of repeated rows keeps every row once, wherever rows are pasted and the other side writes', () => {
    const rows = fc.array(fc.tuple(fc.nat(6), fc.constantFrom('yes', 'no'), fc.nat(4)), {
      minLength: 950,
      maxLength: 3000,
      size: 'max',
    })
    fc.assert(
      fc.property(rows, fc.integer({ min: 1, max: 6000 }), fc.boolean(), (list, pasted, held) => {
        const base = list.map((cells) => `| ${cells.join(' | ')} |`)
        const paste = Array.from({ length: pasted }, (_, at) => `new ${at}`)
        const written = (lines: readonly string[], at: number) => lines.map((line, i) => (i === at ? 'theirs' : line))
        const longer = [...base.slice(0, 50), ...paste, ...base.slice(50)]
        const mine = [...longer.slice(0, -1), 'last']
        const theirs = held ? written(longer, pasted + 500) : written(base, 500)
        const both = textOf(written(mine, pasted + 500))
        expect(mergedOn(textOf(base), textOf(mine), textOf(theirs)) === both).toBe(true)
        expect(mergedOn(textOf(base), textOf(theirs), textOf(mine)) === both).toBe(true)
      }),
      { numRuns: 15 },
    )
  })
  test('keeps a word in its row when more is pasted than one search may cost, with rows of the note among it', () => {
    const base = Array.from({ length: 3_000 }, (_, at) => `| ${(at * at) % 7} | ${(at * at) % 11} |`)
    const paste = Array.from({ length: 20_000 }, (_, at) => (at % 3 ? `new ${at}` : (base[(at * 31) % 3_000] ?? '')))
    const longer = [...base.slice(0, 50), ...paste, ...base.slice(50), 'last']
    const wrote = (lines: readonly string[], at: number) => textOf(lines.map((line, i) => (i === at ? 'theirs' : line)))
    expect(mergedOn(textOf(base), textOf(longer), wrote(base, 1_500)) === wrote(longer, 21_500)).toBe(true)
  })
  test('property: that both sides changed alike is that change, made once', () => {
    const row = fc.constantFrom('', '', 'a', '- [ ] ', '| 1 |')
    const change = fc.tuple(fc.nat(200), fc.nat(2), fc.array(row, { maxLength: 1 }))
    fc.assert(
      fc.property(
        fc.array(row, { minLength: 100, maxLength: 200, size: 'max' }),
        fc.array(change, { minLength: 20, maxLength: 40, size: 'max' }),
        (base, changes) => {
          const now = [...base]
          for (const [at, gone, come] of changes) now.splice(at, gone, ...come)
          expect(mergedOn(textOf(base), textOf(now), textOf(now))).toBe(textOf(now))
        },
      ),
      { numRuns: 50 },
    )
  })
  test('written anew takes a bounded number of comparisons', () => {
    const base = textOf(noteOf(20_000))
    const anew = textOf(noteOf(20_000).map((line, at) => (at % 40 ? `another ${line.length * at} here` : '')))
    expect(compares(() => mergedOn(base, anew, `${base}theirs\n`))).toBeLessThan(150_000_000)
    expect(mergedOn(base, anew, `${base}theirs\n`)).toContain('theirs\n')
  })
  test('put in another order takes a bounded search, however long it is', () => {
    const sorts = (lines: number) => () => {
      const note = noteOf(lines)
      const base = textOf(note)
      const sorted = textOf(note.map((_, at) => note[(at * 7_919) % lines] ?? ''))
      const out = mergedOn(base, sorted, `${base}theirs\n`)
      expect(out === `${sorted}theirs\n`).toBe(true)
      return out
    }
    expect(compares(sorts(50_000))).toBeLessThan(compares(sorts(10_000)) * 2)
  })
  test('with more changes than one search may cost is still compared to its end', () => {
    const lines = noteOf(30_000).map((line) => `${line}\n`)
    const mine = textOf(changedAt(lines, 4, (line) => `${line}\n`))
    const wrote = (text: string) => text.replace('line 20002 of', 'line 20002 theirs of')
    expect(mergedOn(textOf(lines), mine, wrote(textOf(lines))) === wrote(mine)).toBe(true)
  })
  test('with long passages written anew takes a bounded number of comparisons', () => {
    const passage = (word: string, at: number) => `${word}${at} `.repeat(500)
    const note = (word: string) =>
      textOf(Array.from({ length: 80 }, (_, at) => (at % 2 ? passage('kept', at).repeat(2) : passage(word, at))))
    const now = note('new')
    expect(mergedOn(note('old'), now, `${note('old')}theirs\n`)).toBe(`${now}theirs\n`)
    expect(work.compared).toBeLessThan(250_000_000)
  })
  test('with a word replaced in very many paragraphs keeps what the other side wrote in one of them', () => {
    const words = noteOf(40).join(' ')
    const base = textOf(
      noteOf(800).map((line, at) => (at % 2 ? `${words} ${words}` : `colour ${line} ${words} colour`)),
    )
    const mine = (text: string) => text.replaceAll('colour', 'color')
    const theirs = base.replace('line 798 of', 'line 798 theirs of')
    expect(mergedOn(base, mine(base), theirs) === mine(theirs)).toBe(true)
  })
  test.each(['more blank lines', 'another text'])('is read a few times, not once a blank line, beside %s', (other) => {
    const lines = noteOf(10_000).map((line) => `${line}\n`)
    const mine = textOf(changedAt(lines, 50, (line) => `${line}\n`))
    const anew = lines.map((_, at) => `${at} written anew\n`)
    const theirs = textOf(other === 'another text' ? anew : changedAt(lines, 70, (line) => `${line}\n`))
    const base = textOf(lines)
    mergedOn(base, mine, theirs)
    expect(work.read).toBeLessThan(base.length * 20)
  })
})
