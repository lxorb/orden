import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { growth, GROWS_AT_MOST } from '../../../scripts/growth'
import { changes, edited, note } from '../test/markdown'
import { CONTESTED, diverge, excerpt } from './diverge'
import { mergedOn } from './merged-on'

const LOCAL_NEWER = { local: 2, remote: 1 }
const REMOTE_NEWER = { local: 1, remote: 2 }
function spelledAnew(base: string, local: string, remote: string): string[] {
  const known = new Set([...local.split(/\s+/), ...remote.split(/\s+/)])
  return [LOCAL_NEWER, REMOTE_NEWER].flatMap((times) =>
    (diverge(base, local, remote, times).resolution ?? '').split(/\s+/).filter((word) => !known.has(word)),
  )
}
function cleanLinesAreWhole(base: string, local: string, remote: string, merge: string) {
  const linesOf = (text: string) => text.split('\n').filter(Boolean)
  const [before, mine, theirs, out] = [base, local, remote, merge].map(linesOf) as [
    string[],
    string[],
    string[],
    string[],
  ]
  const owed = [
    ...mine.filter((line) => !before.includes(line)),
    ...theirs.filter((line) => !before.includes(line)),
    ...before.filter((line) => mine.includes(line) && theirs.includes(line)),
  ]
  return {
    missing: owed.filter((line) => !out.includes(line)),
    extra: out.filter((line) => !owed.includes(line)),
  }
}

const PLAN = '# Plan\n\nWe ship on Monday after the review.\n'

describe('diverge', () => {
  test.each([
    [
      'the same word changed two ways',
      'We meet at noon.\n',
      'We meet at one.\n',
      'We meet at two.\n',
      'We meet at one two.\n',
      'minor',
    ],
    [
      'one rewrite that reads as two edits',
      'We ship on Monday after the review. mk2z the\n\n- milk\n- eggs\n',
      'We ship on Monday plan mk33z review mk15z monday after the review. mk2z the\n mk7z milk\n- milk\n- eggs\n',
      'We ship on Monday after mk2z the on ship milk mk25z monday\n\n- milk\n- eggs\n',
      'We ship on Monday plan mk33z review mk15z monday after mk2z the on ship milk mk25z monday\n mk7z milk\n- milk\n- eggs\n',
      'clean',
    ],
  ])('the words of both stand once, the newer first: %s', (_, base, newer, older, both, verdict) => {
    const here = diverge(base, newer, older, LOCAL_NEWER)
    expect([here.verdict, here.resolution]).toEqual([verdict, both])
    const there = diverge(base, older, newer, REMOTE_NEWER)
    expect([there.verdict, there.resolution]).toEqual([verdict, both])
  })
  test('property: a text it gives holds every word typed on either side, and none twice', () => {
    fc.assert(
      fc.property(note, changes, changes, fc.boolean(), (base, mine, theirs, first) => {
        const typed = (tag: string) => (one: (typeof mine)[number], at: number) => ({ ...one, words: `${tag}${at}z` })
        const local = edited(base, mine.map(typed('L')))
        const remote = edited(base, theirs.map(typed('R')))
        const { resolution } = diverge(base, local, remote, first ? LOCAL_NEWER : REMOTE_NEWER)
        if (resolution === null) return
        const words = (text: string) => (text.match(/[LR]\d+z/g) ?? []).sort()
        expect(words(resolution)).toEqual([...words(local), ...words(remote)].sort())
      }),
      { numRuns: 1000 },
    )
  })
  test('the same line taken out on both sides beside its copy, with a heading changed here, loses no other line', () => {
    const base = '# Shop\n- [ ] milk\n- [ ] milk\n- [ ] eggs\n'
    const local = '# Shopping\n- [ ] milk\n- [ ] eggs\n'
    const remote = '# Shop\n- [ ] milk\n- [ ] eggs\n'
    for (const [one, other] of [
      [local, remote],
      [remote, local],
    ] as const) {
      const result = diverge(base, one, other, LOCAL_NEWER)
      expect(result.resolution).toBe(local)
    }
  })
  test('edits in different paragraphs are clean, and the resolution holds both', () => {
    const base = 'First paragraph here.\n\nSecond paragraph there.\n'
    const local = 'First paragraph, edited here.\n\nSecond paragraph there.\n'
    const remote = 'First paragraph here.\n\nSecond paragraph edited there.\n'
    const result = diverge(base, local, remote, LOCAL_NEWER)
    expect(result.verdict).toBe('clean')
    expect(result.resolution).toBe('First paragraph, edited here.\n\nSecond paragraph edited there.\n')
  })
  test('a sentence written two ways: diverged, by size', () => {
    const base = 'We should ship the release on Monday after the review.\n'
    const local = 'Let us hold the release until every reviewer has signed off on it.\n'
    const remote = 'The release goes out Friday morning, whatever the review says.\n'
    const result = diverge(base, local, remote, LOCAL_NEWER)
    expect(result.verdict).toBe('diverged')
    expect(result.overlaps.some((overlap) => overlap.asks === 'size')).toBe(true)
    expect(result.overlaps.every((overlap) => overlap.size > 0)).toBe(true)
    expect(result.resolution).toBeNull()
  })
  test('the boundary is CONTESTED characters, inclusive', () => {
    const word = (length: number) => 'x'.repeat(length)
    const fits = Math.floor(CONTESTED / 3)
    const small = diverge(`a ${word(fits)} b`, `a ${'y'.repeat(fits)} b`, `a ${'z'.repeat(fits)} b`, LOCAL_NEWER)
    expect(small.overlaps[0]?.size).toBeLessThanOrEqual(CONTESTED)
    expect(small.verdict).toBe('minor')
    const big = fits + 1
    const large = diverge(`a ${word(big)} b`, `a ${'y'.repeat(big)} b`, `a ${'z'.repeat(big)} b`, LOCAL_NEWER)
    expect(large.overlaps[0]?.size).toBeGreaterThan(CONTESTED)
    expect(large.verdict).toBe('diverged')
  })
  test.each([
    ['is one block of code', '```\n', false],
    ['is paragraphs when the fence never closes', '', true],
  ])('a note under a fence %s', (_, end, asks) => {
    const note = (middle: string) => `\`\`\`\nKeep this.\n\n${middle}Keep that.\n${end}`
    const result = diverge(
      note('Buy milk\n\n'),
      note(''),
      note('Buy milk and eggs and bread and cheese\n\n'),
      LOCAL_NEWER,
    )
    expect(result.overlaps.some((overlap) => overlap.asks === 'block')).toBe(asks)
  })
  test('a paragraph deleted on one side and rewritten on the other asks', () => {
    const base = 'Keep this.\n\nBuy milk\n\nKeep that.\n'
    const local = 'Keep this.\n\nKeep that.\n'
    const remote = 'Keep this.\n\nBuy milk and eggs and bread and cheese\n\nKeep that.\n'
    const result = diverge(base, local, remote, LOCAL_NEWER)
    expect(result.verdict).toBe('diverged')
    expect(result.overlaps.some((overlap) => overlap.asks === 'block')).toBe(true)
  })
  test('a paragraph deleted on one side and a typo fixed in it on the other does not', () => {
    const base = 'Keep this.\n\nBuy mlik\n\nKeep that.\n'
    const local = 'Keep this.\n\nKeep that.\n'
    const remote = 'Keep this.\n\nBuy milk\n\nKeep that.\n'
    expect(diverge(base, local, remote, LOCAL_NEWER).verdict).not.toBe('diverged')
  })
  test('a list item deleted while the other side appended to it asks, touching or not', () => {
    const base = '- one\n- buy milk\n- three\n'
    const local = '- one\n- three\n'
    const remote = '- one\n- buy milk, eggs, bread and some cheese\n- three\n'
    expect(diverge(base, local, remote, REMOTE_NEWER).verdict).toBe('diverged')
  })
  test('front matter the merge would break asks', () => {
    const base = '---\na: 1\n---\nb: 2\n'
    const local = '---\na: 1\nb: 2\n---\n'
    const remote = '---\na: 1\n---\n# heading\n'
    const result = diverge(base, local, remote, LOCAL_NEWER)
    expect(result.broken).toBe('front-matter')
    expect(result.verdict).toBe('diverged')
  })
  test('a fence the merge would leave open asks', () => {
    const result = diverge('cc\ncc\n```\n```\n', '```\ncc\n\ncc\n```\n', '', REMOTE_NEWER)
    expect(result.broken).toBe('fence')
    expect(result.verdict).toBe('diverged')
  })
  test('the excerpt is the first contested passage of each side, the differences marked', () => {
    const base = 'Intro.\n\nWe should ship the release on Monday after the review.\n\nOutro.\n'
    const local = 'Intro.\n\nLet us hold the release until every reviewer has signed off.\n\nOutro.\n'
    const remote = 'Intro.\n\nThe release goes out Friday morning, whatever the review says.\n\nOutro.\n'
    const result = diverge(base, local, remote, LOCAL_NEWER)
    const shown = excerpt(base, local, remote, result.overlaps)
    expect(shown.local.text).toBe('Let us hold the release until every reviewer has signed off.')
    expect(shown.remote.text).toBe('The release goes out Friday morning, whatever the review says.')
    expect(shown.local.marks.length).toBeGreaterThan(0)
    expect(shown.remote.marks.length).toBeGreaterThan(0)
    for (const [from, to] of [...shown.local.marks, ...shown.remote.marks]) {
      expect(from).toBeLessThan(to)
    }
  })
  test('the marks are whole words, and only the words that differ', () => {
    const base = 'Intro.\n\nWe meet on the old bridge at noon with the whole team today.\n\nOutro.\n'
    const local = 'Intro.\n\nWe meet on the new bridge at one with the whole team today.\n\nOutro.\n'
    const remote = 'Intro.\n\nWe meet on the stone bridge at two with the whole team tomorrow.\n\nOutro.\n'
    const shown = excerpt(base, local, remote, diverge(base, local, remote, LOCAL_NEWER).overlaps)
    const marked = (side: { text: string; marks: [number, number][] }) =>
      side.marks.map(([from, to]) => side.text.slice(from, to))
    expect(marked(shown.local)).toEqual(['new', 'one', 'today'])
    expect(marked(shown.remote)).toEqual(['stone', 'two', 'tomorrow'])
  })
  test('a long line is cut down to the passage and some context', () => {
    const filler = 'word '.repeat(200)
    const base = `${filler}alpha beta gamma ${filler}`
    const local = `${filler}alpha BETA-ONE gamma ${filler}`
    const remote = `${filler}alpha BETA-TWO gamma ${filler}`
    const shown = excerpt(base, local, remote, diverge(base, local, remote, LOCAL_NEWER).overlaps)
    expect(shown.local.text.length).toBeLessThan(400)
    expect(shown.local.text).toContain('BETA-ONE')
  })
  test('property: diverge(B, L, B) is clean, and resolves to L', () => {
    fc.assert(
      fc.property(note, changes, (base, mine) => {
        const local = edited(base, mine)
        const result = diverge(base, local, base, LOCAL_NEWER)
        expect(result.verdict).toBe('clean')
        expect(result.resolution).toBe(local)
      }),
      { numRuns: 1000 },
    )
  })
  test('property: disjoint edits are clean and the resolution holds both', () => {
    fc.assert(
      fc.property(note, note, changes, changes, (first, second, mine, theirs) => {
        const separator = '\n\n<!-- apart -->\n\n'
        const base = `${first}${separator}${second}`
        const local = `${edited(first, mine)}${separator}${second}`
        const remote = `${first}${separator}${edited(second, theirs)}`
        const result = diverge(base, local, remote, LOCAL_NEWER)
        expect(result.overlaps).toEqual([])
        if (result.broken === null) {
          expect(result.verdict).toBe('clean')
          expect(result.resolution).toBe(`${edited(first, mine)}${separator}${edited(second, theirs)}`)
        }
      }),
      { numRuns: 1000 },
    )
  })
  test('a task each side added, either side of one both deleted, leaves the rest alone', () => {
    const base = '- [ ] alpha\n- [ ] gone item\n- [ ] beta\n- [ ] gamma\n'
    const local = '- [ ] call Ann\n- [ ] alpha\n- [ ] beta\n- [ ] gamma\n'
    const remote = '- [ ] alpha\n- [ ] beta\n- [ ] gamma\n- [ ] call Eve\n'
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      const result = diverge(base, local, remote, times)
      expect(result.verdict).toBe('clean')
      for (const task of ['alpha', 'beta', 'gamma']) {
        expect(result.resolution).toContain(`- [ ] ${task}\n`)
      }
      expect(result.resolution).toMatch(/^(- \[ \] )?call Ann\n.*call Eve\n$/s)
      expect(result.resolution).not.toContain('gone item')
    }
  })
  test('a task one side added above the one the other side ticked leaves the tick where it was', () => {
    const base = '- [ ] Call Ann\n- [ ] Pay rent\n'
    const local = '- [ ] Call Bob\n- [ ] Call Ann\n- [ ] Pay rent\n'
    const remote = '- [x] Call Ann\n- [ ] Pay rent\n'
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      const result = diverge(base, local, remote, times)
      expect(result.verdict).toBe('clean')
      expect(result.resolution).toBe('- [ ] Call Bob\n- [x] Call Ann\n- [ ] Pay rent\n')
    }
  })
  test.each([
    ['buy milk and eggs\n', 'buy milk and bread\n', 'buy milk and fresh eggs\n', 'buy milk and fresh bread\n'],
    ['Call Ann on Friday.\n', 'Call Ann on Monday.\n', 'Call Ann on next Friday.\n', 'Call Ann on next Monday.\n'],
    [
      '- [ ] Call Ann on Friday\n',
      '- [ ] Call Ann on Monday\n',
      '- [ ] Call Ann on next Friday\n',
      '- [ ] Call Ann on next Monday\n',
    ],
    [
      'The cat sat on the mat.\n',
      'The cat sat under the mat.\n',
      'The cat sat quietly on the mat.\n',
      'The cat sat quietly under the mat.\n',
    ],
  ])(
    'a word put in before a word the other side replaced goes before its replacement (%j)',
    (base, local, remote, both) => {
      for (const [one, other] of [
        [local, remote],
        [remote, local],
      ] as const) {
        for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
          const result = diverge(base, one, other, times)
          expect(result.verdict).toBe('clean')
          expect(result.resolution).toBe(both)
        }
      }
    },
  )
  test.each([
    ['- [ ] milk\n', '- [x] milk\n', '- [ ] eggs\n- [x] milk\n', '- [ ] eggs\n- [x] milk\n'],
    ['- [ ] a\n- [ ] b\n', '- [ ] a\n- [ ] new\n- [x] b\n', '- [ ] a\n- [x] b\n', '- [ ] a\n- [ ] new\n- [x] b\n'],
    [
      '- [ ] pay bike\n- [ ] call book\n',
      '- [ ] pay bike\n- [ ] rent buy\n- [x] call book\n',
      '- [x] pay bike\n- [x] call book\n',
      '- [x] pay bike\n- [ ] rent buy\n- [x] call book\n',
    ],
  ])('a task added above one both ticked leaves its own box alone (%j)', (base, local, remote, both) => {
    for (const [one, other] of [
      [local, remote],
      [remote, local],
    ] as const) {
      for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
        const result = diverge(base, one, other, times)
        expect(result.verdict).toBe('clean')
        expect(result.resolution).toBe(both)
      }
    }
  })
  test.each([
    [
      '- [ ] Call Bob\n- [ ] Buy milk\n',
      '- [ ] Call Bob at noon\n- [ ] Pay rent\n- [ ] Buy milk\n',
      '- [ ] Call Bob today\n- [ ] Buy milk\n',
    ],
    ['- [ ] Call Bob\n', '- [ ] Call Bob\n- [ ] Pay rent\n', '- [ ] Call Bob today\n'],
    ['- [ ] Call Bob', '- [ ] Call Bob\n- [ ] Pay rent', '- [ ] Call Bob today'],
    ['- [ ] Call Bob\n', '- [ ] Call Bob!\n- [ ] Pay rent\n', '- [x] Call Bob today\n'],
  ])('words added to a line the other side broke there stay on their own line (%j)', (base, local, remote) => {
    for (const [one, other] of [
      [local, remote],
      [remote, local],
    ] as const) {
      for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
        const result = diverge(base, one, other, times)
        if (result.verdict !== 'clean') continue
        const words = new Set(base.match(/[\p{L}\p{N}]+/gu) ?? [])
        const added = [...one.split('\n'), ...other.split('\n')].filter((line) =>
          (line.match(/[\p{L}\p{N}]+/gu) ?? []).every((word) => !words.has(word)),
        )
        const lines = (result.resolution ?? '').split('\n')
        for (const line of added) expect(lines).toContain(line)
      }
    }
  })
  test('tasks each side added beside ones the other deleted stay tasks of their own', () => {
    const base = '- [ ] alpha\n- [ ] beta\n- [ ] new item\n- [ ] gamma\n'
    const local = '- [ ] new item\n- [ ] read a book\n'
    const remote = '- [ ] alpha\n- [ ] beta\n- [ ] new item\n- [ ] fix gamma\n- [ ] gamma\n'
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      const result = diverge(base, local, remote, times)
      expect(result.verdict).toBe('clean')
      expect(result.resolution).toMatch(
        /^- \[ \] new item\n(- \[ \] fix gamma\n- \[ \] read a book|- \[ \] read a book\n- \[ \] fix gamma)\n$/,
      )
    }
  })
  test.each([
    ['- call Ann\n', '- L call Ann z\n- call Ann\n', '- R call Ann x\n'],
    ['alpha\n', 'L Book dentist z\n', 'R beta y\nalpha\nR Pay rent z\n'],
    ['Renew passport\n', '\n', 'R Renew passport z\nR alpha z\n'],
  ])('lines added or rewritten on both sides around one line come out whole (%j)', (base, local, remote) => {
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      const result = diverge(base, local, remote, times)
      if (result.verdict !== 'clean') continue
      expect(cleanLinesAreWhole(base, local, remote, result.resolution ?? '')).toEqual({
        missing: [],
        extra: [],
      })
    }
  })
  test('a blank line one side took out and the other wrote in is settled as written', () => {
    const base = 'Intro.\n\nOutro.\n'
    const local = 'Intro.\nOutro.\n'
    const remote = 'Intro.\nA line written into the blank one, long enough to be a sentence.\nOutro.\n'
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      const result = diverge(base, local, remote, times)
      expect(result.verdict).not.toBe('diverged')
      expect(result.resolution).toBe(remote)
    }
  })
  test('property: boxes ticked on one side and tasks added or deleted on the other, merged clean, stay on their tasks', () => {
    const items = ['milk', 'eggs', 'Pay rent', 'Call mum', 'Book dentist', 'alpha', 'beta']
    const added = ['Water plants', 'wash car', 'fix the bike', 'Renew passport']
    const box = (ticked: boolean) => (ticked ? '- [x] ' : '- [ ] ')
    const sideOf = (count: number) =>
      fc.record({
        does: fc.array(fc.constantFrom('keep', 'tick', 'drop'), {
          minLength: count,
          maxLength: count,
        }),
        adds: fc.array(fc.tuple(fc.nat(10), fc.constantFrom(...added), fc.boolean()), {
          maxLength: 2,
        }),
      })
    const tasks = fc
      .uniqueArray(fc.tuple(fc.constantFrom(...items), fc.boolean()), {
        minLength: 1,
        maxLength: 5,
        selector: ([item]) => item,
      })
      .chain((list) => fc.tuple(fc.constant(list), sideOf(list.length), sideOf(list.length), fc.boolean()))
    fc.assert(
      fc.property(tasks, ([list, mine, theirs, ends]) => {
        const text = (lines: readonly string[]) => lines.join('\n') + (ends ? '\n' : '')
        const sideText = (side: typeof mine, tag: string) => {
          const lines: string[] = []
          list.forEach(([item, ticked], at) => {
            if (side.does[at] !== 'drop') lines.push(box(side.does[at] === 'tick' ? !ticked : ticked) + item)
          })
          side.adds.forEach(([at, item, ticked], index) =>
            lines.splice(at % (lines.length + 1), 0, `${box(ticked)}${tag}${index} ${item}`),
          )
          return lines
        }
        const local = sideText(mine, 'L')
        const remote = sideText(theirs, 'R')
        const owed = [
          ...list.flatMap(([item, ticked], at) => {
            const [one, other] = [mine.does[at], theirs.does[at]]
            if (one === 'drop' || other === 'drop') return []
            return [box(one === 'tick' || other === 'tick' ? !ticked : ticked) + item]
          }),
          ...local.filter((line) => / L\d /.test(line)),
          ...remote.filter((line) => / R\d /.test(line)),
        ]
        const base = text(list.map(([item, ticked]) => box(ticked) + item))
        for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
          const result = diverge(base, text(local), text(remote), times)
          if (result.verdict !== 'clean') continue
          const lines = (result.resolution ?? '').split('\n').filter(Boolean)
          expect(lines.filter((line) => !owed.includes(line))).toEqual([])
          expect(owed.filter((line) => !lines.includes(line))).toEqual([])
        }
      }),
      { numRuns: 500 },
    )
  })
  test('property: tasks added and deleted on both sides, merged clean, are each whole', () => {
    const items = ['Buy milk', 'Pay rent', 'Call mum', 'Book dentist', 'alpha', 'beta', 'gamma']
    const pool = [...items, 'new task', 'new item', 'call Ann', 'call Eve', 'read a book']
    const sideOf = (lines: readonly string[]) =>
      fc
        .tuple(
          fc.array(fc.boolean(), { minLength: lines.length, maxLength: lines.length }),
          fc.array(fc.tuple(fc.nat(10), fc.constantFrom(...pool), fc.constantFrom('x', 'y', 'z')), {
            maxLength: 2,
          }),
        )
        .map(([keep, added]) => {
          const out: (string | [string, string])[] = lines.filter((_, at) => keep[at])
          for (const [at, item, tag] of added) out.splice(at % (out.length + 1), 0, [item, tag])
          return out
        })
    const tasks = fc
      .uniqueArray(fc.constantFrom(...pool), { minLength: 1, maxLength: 6 })
      .chain((lines) => fc.tuple(fc.constant(lines), sideOf(lines), sideOf(lines)))
    fc.assert(
      fc.property(fc.constantFrom('- [ ] ', '- ', ''), tasks, (mark, [lines, mine, theirs]) => {
        const text = (list: readonly (string | [string, string])[], side: string) =>
          list
            .map((one) => (typeof one === 'string' ? one : `${side} ${one[0]} ${one[1]}`))
            .map((one) => `${mark}${one}\n`)
            .join('')
        const base = text(lines, '')
        const local = text(mine, 'L')
        const remote = text(theirs, 'R')
        for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
          const result = diverge(base, local, remote, times)
          if (result.verdict !== 'clean') continue
          expect(cleanLinesAreWhole(base, local, remote, result.resolution ?? '')).toEqual({
            missing: [],
            extra: [],
          })
        }
      }),
      { numRuns: 1000 },
    )
  })
  test('a line one side wrote that the other wrote too and went on from is not asked about', () => {
    const base = '# Plan\n\nthe line both of them start from\n'
    const line = '\nMachine one, from the train: the platform moved to track nine.\n'
    const local = `${base}${line}`
    const remote = `${base}${line}\nMeanwhile at the desk we drafted the budget for spring.\n`
    for (const times of [REMOTE_NEWER, { local: 2, remote: 1 }]) {
      const result = diverge(base, local, remote, times)
      expect(result.verdict).not.toBe('diverged')
      expect(result.resolution).toBe(remote)
    }
  })
  const distinctTimes = fc
    .tuple(fc.integer({ min: 0, max: 1000 }), fc.integer({ min: 0, max: 1000 }))
    .filter(([one, other]) => one !== other)
  test('property: diverge(B, L, R) and diverge(B, R, L) give the same verdict and words', () => {
    fc.assert(
      fc.property(note, changes, changes, distinctTimes, (base, mine, theirs, [one, other]) => {
        const local = edited(base, mine)
        const remote = edited(base, theirs)
        const forward = diverge(base, local, remote, { local: one, remote: other })
        const backward = diverge(base, remote, local, { local: other, remote: one })
        expect(backward.verdict).toBe(forward.verdict)
        expect(backward.resolution).toBe(forward.resolution)
      }),
      { numRuns: 2000 },
    )
  })
  test('a line replaced by a paste of long lines on each side is read in about the time of one diff', () => {
    const words = ['the', 'cat', 'sat', 'on', 'mat', 'we', 'met', 'at', 'noon', 'it', 'was', 'late']
    let seed = 1
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
    const line = () => {
      let text = ''
      while (text.length < 990) text += `${words[Math.floor(next() * words.length)]} `
      return text.slice(0, 990)
    }
    const local = Array.from({ length: 200 }, line)
    const remote = Array.from({ length: 200 }, line)
    const base = `${line()}\n`
    const pasted = (lines: string[], count: number) => `${lines.slice(0, count).join('\n')}\n`
    expect(growth((count) => diverge(base, pasted(local, count), pasted(remote, count), LOCAL_NEWER), 50)).toBeLessThan(
      GROWS_AT_MOST,
    )
  })
  test('a word changed at each end of a hundred kilobytes is clean', () => {
    const paragraph = 'The plan for tomorrow is to write, then to rest, then to write again.\n\n'
    const base = paragraph.repeat(Math.ceil(100_000 / paragraph.length))
    const local = base.replace('rest', 'sleep')
    const last = base.lastIndexOf('write')
    const remote = `${base.slice(0, last)}draw${base.slice(last + 'write'.length)}`
    const result = diverge(base, local, remote, LOCAL_NEWER)
    expect(result.verdict).toBe('clean')
    expect(result.overlaps).toEqual([])
    expect(result.resolution).toContain('sleep')
    expect(result.resolution).toContain('draw again')
  })
  test('takes the fuller of two additions when one holds the other', () => {
    const local = `${PLAN}\ncall Bob at 3\n`
    const remote = `${PLAN}\ncall Bob at 3 about the rent\n`
    for (const times of [LOCAL_NEWER, REMOTE_NEWER]) {
      expect(diverge(PLAN, local, remote, times).resolution).toBe(remote)
    }
  })
})
describe('a merge never glues two words that were apart on both sides (lxorb/orden-issues#2068)', () => {
  test.each([
    ['', 'milk mk5z', 'plan we mk1z on\nmk8z'],
    ['', 'mk15z ship eggs', 'review milk mk17z review'],
    [
      '# Ideas\n\nA long paragraph about what comes next.\n',
      'A long paragraph about what comes next.\n',
      '# Ideas mk18z\n\nA long paragraph about what comes next.\n',
    ],
    ['plan mk3z mk5z on', 'plan mk3z on', 'plan mk3z mk5z mk7z on'],
    ['plan mk3z mk5z on', 'plan mk5z on', 'plan mk3z on'],
  ])('%j', (base, local, remote) => {
    expect(spelledAnew(base, local, remote)).toEqual([])
    expect(spelledAnew(base, remote, local)).toEqual([])
  })
  test('property: words dropped and written on both sides, across lines', () => {
    let marker = 0
    const word = fc.oneof(fc.constantFrom('#', 'the', 'plan', 'we', 'eggs', 'review', 'on'), fc.constant(''))
    const part = fc.record({ word, end: fc.constantFrom(' ', ' ', '\n', '\n\n') })
    const named = (parts: readonly { word: string; end: string }[]) =>
      parts.map((one) => (one.word ? one : { ...one, word: `mk${String(++marker)}z` }))
    const step = fc.record({ at: fc.nat(), drop: fc.nat({ max: 4 }), put: fc.array(part, { maxLength: 6 }) })
    fc.assert(
      fc.property(
        fc.array(part, { maxLength: 10 }),
        fc.array(step, { maxLength: 3 }),
        fc.array(step, { maxLength: 3 }),
        (start, mine, theirs) => {
          const parts = named(start)
          const side = (steps: readonly { at: number; drop: number; put: { word: string; end: string }[] }[]) =>
            steps.reduce((now, one) => {
              const at = one.at % (now.length + 1)
              return [...now.slice(0, at), ...named(one.put), ...now.slice(at + one.drop)]
            }, parts)
          const [b, l, r] = [parts, side(mine), side(theirs)].map((one) =>
            one.map((each) => each.word + each.end).join(''),
          ) as [string, string, string]
          expect(spelledAnew(b, l, r)).toEqual([])
          expect(spelledAnew(b, r, l)).toEqual([])
        },
      ),
      { numRuns: 2000 },
    )
  })
})
describe('the same rewrite made on two devices at once', () => {
  test('is kept once', () => {
    const base = 'Title\n=====\n\nwords\n\nPart\n----\n\nmore\n'
    const both = '# Title\n\nwords\n\n## Part\n\nmore\n'
    const judged = diverge(base, both, both, LOCAL_NEWER)
    expect(judged.verdict).toBe('clean')
    expect(judged.resolution).toBe(both)
  })
})
describe('one word that two sides changed (lxorb/orden-issues#3197)', () => {
  const places: [string, (word: string) => string][] = [
    ['a line', (word) => `Meet Anna ${word} in town\n`],
    ['a list item', (word) => `- [ ] milk\n- [ ] pay ${word} now\n- plum\n`],
    ['a cell', (word) => `| k | v |\n| --- | --- |\n| a | pay ${word} now |\n`],
  ]
  const met = (shown: (word: string) => string, words: readonly string[], times = LOCAL_NEWER) => {
    const [base = '', local = '', remote = ''] = words.map(shown)
    const { verdict, resolution } = diverge(base, local, remote, times)
    return [verdict, resolution]
  }
  test.each(places)('stands in both ways, each as somebody wrote it: %s', (_, shown) => {
    for (const [was, one, other] of [
      ['10:00', '11:00', '10:30'],
      ['24.12', '31.12', '24.11'],
      ['3.50', '4.50', '3.90'],
      ['3,50', '4,50', '3,90'],
      ['2026-12-24', '2027-12-24', '2026-12-31'],
      ['a@b.ch', 'c@b.ch', 'a@d.ch'],
      ["don't", "won't", "don'ts"],
      ['https://a.b/c', 'https://a.b/d', 'https://e.f/c'],
    ] as const) {
      expect(met(shown, [was, one, other])).toEqual(['minor', shown(`${one} ${other}`)])
      expect(met(shown, [was, one, other], REMOTE_NEWER)).toEqual(['minor', shown(`${other} ${one}`)])
      expect(met(shown, [was, one, one])).toEqual(['clean', shown(one)])
    }
  })
  test.each(places)('a link leads to one place, the newer: %s', (_, shown) => {
    for (const words of [
      ['[a](n/b.md)', '[a](n/c.md)', '[a](m/b.md)'],
      ['[a](https://a.b/c)', '[a](https://a.b/d)', '[a](https://e.f/c)'],
      ['![[a.png]]', '![[b.png]]', '![[c.png]]'],
      ['[[My Plan|it]]', '[[Your Plan|it]]', '[[My Idea|it]]'],
      ['<https://a.b>', '<https://a.c>', '<https://a.d>'],
      ['[a](u)', '[a](v)', 'a'],
    ]) {
      expect(met(shown, words)).toEqual(['minor', shown(words[1] ?? '')])
      expect(met(shown, words, REMOTE_NEWER)).toEqual(['minor', shown(words[2] ?? '')])
    }
  })
  test('a word written beside another that changed stays apart from it', () => {
    for (const [base, local, remote, merge] of [
      ['- Anna, tea\n', '- 24.12. Anna, tea\n', '- Bob, tea\n', '- 24.12. Bob, tea\n'],
      ['Anna: tea\n', '10.5. Anna: tea\n', 'Bob: tea\n', '10.5. Bob: tea\n'],
      ['call Dr. **Lee** now\n', 'call Dr. now\n', 'call Dr. **Kim** now\n', 'call Dr. Kim now\n'],
    ] as const)
      expect(diverge(base, local, remote, LOCAL_NEWER).resolution).toBe(merge)
  })
  test('a property holds the newer', () => {
    const shown = (word: string) => `---\ndue: ${word}\n---\nwords\n`
    expect(met(shown, ['2026-12-24', '2027-12-24', '2026-12-31'])).toEqual(['minor', shown('2027-12-24')])
  })
})
test('two copies that changed the properties apart meet property by property (lxorb/orden-issues#2825)', () => {
  const [base, times] = ['---\nstatus: Todo\ntags: [a]\n---\nThe plan is good.\n', { local: 2, remote: 1 }]
  const met = (local: string, remote: string, from = base) => {
    const { verdict, resolution } = diverge(from, local, remote, times)
    expect(verdict).toBe('minor')
    expect(mergedOn(from, local, remote)).toBe(resolution)
    return resolution
  }
  const [bare, one] = ['The plan is good.\n', '---\ntags: [a]\n---\nThe plan is good.\n']
  expect(met(bare, one.replace('[a]', '[a, b]'), one)).toBe(one.replace('[a]', '[a, b]'))
  expect(met(`---\nstatus: Doing\n---\n${bare}`, `---\ndue: 1\n---\n${bare}`, bare)).toBe(
    `---\nstatus: Doing\ndue: 1\n---\n${bare}`,
  )
  const far = [
    base.replace('Todo', 'Doing').replace('[a]', '[a, b]').replace('plan', 'big plan'),
    base.replace('Todo', 'Done').replace('[a]', '[c]').replace('good', 'very good'),
  ] as const
  expect(met(...far)).toBe('---\nstatus: Doing\ntags: [c, b]\n---\nThe big plan is very good.\n')
})
test('a note has its properties once, beside a line of them that is not finished (lxorb/orden-issues#3198)', () => {
  const rows = ['title: Plan', 'tags: [one, two]', 'due: 1']
  const note = (list: readonly string[], above = '') => `${above}---\n${list.join('\n')}\n---\nFirst line\n`
  const merges = (base: string, one: string, other: string) =>
    [LOCAL_NEWER, REMOTE_NEWER].flatMap((times) => [
      diverge(base, one, other, times).resolution,
      diverge(base, other, one, times).resolution,
    ])
  const titled = (list: readonly string[]) => list.map((row) => row.replace('Plan', 'Big Plan'))
  for (const half of ['sta', 'two words', '# aside', 'http://a.b/c', 'sta:']) {
    for (const at of [0, 1, 2, 3]) {
      const typed = [...rows.slice(0, at), half, ...rows.slice(at)]
      const spaced = note(typed).replace('due', '\ndue')
      expect(
        merges(note(rows), spaced, note(titled(rows)))
          .join('')
          .match(/^---$|^title/gm),
      ).toHaveLength(12)
      const done = typed.map((row) => (row === half ? 'status: x' : row))
      for (const now of merges(note(rows), note(typed), note(titled(rows)))) expect(now).toBe(note(titled(typed)))
      for (const now of merges(note(typed), note(done), note(titled(typed)))) expect(now).toBe(note(titled(done)))
    }
  }
  const above = note(rows, '- a line above\n')
  for (const now of merges(note(rows), above, note([...rows, 'status: x'])))
    expect(now).toBe(note([...rows, 'status: x'], '- a line above\n'))
  const joined = [
    ['', '- milk\n- eggs\n- bread\n', '- milk - eggs\n- bread\n', '- milk - eggs\n- bread\n'],
    ['', 'bitter\nalpha beta gamma\n', 'alpha\nbready\nbeta gamma\n', 'bitter\nalpha beta gamma\nbready\n'],
    ['top\n', 'top\none\ntwo three\n', 'top\none two three\n', 'top\none two three\n'],
  ] as const
  for (const [base, one, other, now] of joined) for (const met of merges(base, one, other)) expect(met).toBe(now)
})
