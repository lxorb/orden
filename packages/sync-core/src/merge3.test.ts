import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { changes, edited, note } from '../test/markdown'
import { merge3 } from './merge3'
import { mergedOn } from './merged-on'

describe('merge3', () => {
  test('one side untouched is the other side', () => {
    const merged = merge3('The cat sat.', 'The dog sat.', 'The cat sat.')
    expect(merged.text).toBe('The dog sat.')
    expect(merged.meetings).toEqual([])
  })
  test('edits in different places are both kept', () => {
    const merged = merge3('The cat sat on the mat.', 'The dog sat on the mat.', 'The cat sat on the rug.')
    expect(merged.text).toBe('The dog sat on the rug.')
    expect(merged.meetings).toEqual([])
  })
  test('the same edit on both sides counts once', () => {
    const merged = merge3('I saw teh cat.', 'I saw the cat.', 'I saw the cat.')
    expect(merged.identical.length).toBeGreaterThan(0)
    expect(merged.meetings).toEqual([])
    expect(merged.text).toBe('I saw the cat.')
  })
  test('insertions at one point are both kept, local first', () => {
    const merged = merge3('- a\n', '- a\n- b\n', '- a\n- c\n')
    expect(merged.meetings).toEqual([])
    expect(merged.text).toBe('- a\n- b\n- c\n')
  })
  test('an insertion beside a replacement is beside it, not in it', () => {
    const merged = merge3('Hello world', 'Hello there', 'Hello world!')
    expect(merged.meetings).toEqual([])
    expect(merged.text).toBe('Hello there!')
  })
  test('replacements that overlap meet, and are settled as asked', () => {
    const base = 'I will see the big cat today.'
    const local = 'I will see the small dog today.'
    const remote = 'I will see the big lion today.'
    const [meeting] = merge3(base, local, remote).meetings
    expect(meeting?.base.from).toBeLessThanOrEqual(base.indexOf('big'))
    expect(meeting?.local.length).toBeGreaterThan(0)
    expect(meeting?.remote.length).toBeGreaterThan(0)
    expect(merge3(base, local, remote, () => 'local').text).toBe(local)
    expect(merge3(base, local, remote, () => 'remote').text).toBe(remote)
  })
  test('one passage put back at one point by both sides, worded apart, is kept from both (#2351)', () => {
    const base = 'Intro.\n\nOutro.\n'
    const passage = 'We ship on Monday after the review, with milk and eggs.\n\n'
    const other = passage.replace('Monday', 'Tuesday')
    const local = `Intro.\n\n${passage}Outro.\n`
    const remote = `Intro.\n\n${other}Outro.\n`
    const merged = merge3(base, local, remote, () => 'remote')
    expect(merged.meetings).toEqual([])
    expect(merged.text).toBe(`Intro.\n\n${passage}${other}Outro.\n`)
  })
  test('two different lines appended at one point are both kept', () => {
    const merged = merge3('- milk\n', '- milk\n- eggs and bread\n', '- milk\n- a new kettle\n')
    expect(merged.meetings).toEqual([])
    expect(merged.text).toBe('- milk\n- eggs and bread\n- a new kettle\n')
  })
  test('an insertion strictly inside a span the other replaced meets it', () => {
    const merged = merge3('one two three', 'one tw-o three', 'one 2 three')
    expect(merged.meetings).toHaveLength(1)
  })
  test('a meeting settled both ways loses nothing either side wrote', () => {
    const merged = merge3('the cat sat', 'the dog sat', 'the cow sat')
    for (const word of ['d', 'o', 'g', 'w']) expect(merged.text).toContain(word)
  })
  test('one passage written twice at one point, settled both ways, keeps both', () => {
    const base = 'Intro.\n\nEnd.'
    const line = 'The quick brown fox jumps over the lazy dog today'
    const local = `Intro.\n\n${line}.\nEnd.`
    const remote = `Intro.\n\n${line}, again.\nEnd.`
    const merged = merge3(base, local, remote)
    expect(merged.meetings).toHaveLength(0)
    expect(merged.text).toBe(`Intro.\n\n${line}.\n${line}, again.\nEnd.`)
  })
  test('the size is what both sides wrote plus the ancestor they cover', () => {
    const [meeting] = merge3('a cat b', 'a dog b', 'a cow b').meetings
    const written = [...(meeting?.local ?? []), ...(meeting?.remote ?? [])].reduce(
      (sum, edit) => sum + edit.insert.length,
      0,
    )
    expect(meeting?.size).toBe(written + ((meeting?.base.to ?? 0) - (meeting?.base.from ?? 0)))
  })
  test('never cuts a pair: an emoji changed on one side, a word on the other', () => {
    const merged = merge3('a 😀 b c', 'a 😃 b c', 'a 😀 b d')
    expect(merged.text).toBe('a 😃 b d')
  })
  test('property: merge3(B, L, B) is L', () => {
    fc.assert(
      fc.property(note, changes, (base, mine) => {
        const local = edited(base, mine)
        expect(merge3(base, local, base).text).toBe(local)
        expect(merge3(base, base, local).text).toBe(local)
      }),
      { numRuns: 1000 },
    )
  })
  test('property: disjoint edits both land, whole', () => {
    fc.assert(
      fc.property(note, note, changes, changes, (first, second, mine, theirs) => {
        const separator = '\n\n<!-- apart -->\n\n'
        const base = `${first}${separator}${second}`
        const local = `${edited(first, mine)}${separator}${second}`
        const remote = `${first}${separator}${edited(second, theirs)}`
        const merged = merge3(base, local, remote)
        expect(merged.meetings).toEqual([])
        expect(merged.text).toBe(`${edited(first, mine)}${separator}${edited(second, theirs)}`)
      }),
      { numRuns: 1000 },
    )
  })
  test('property: which side is local changes nothing but the order at a shared point', () => {
    fc.assert(
      fc.property(note, changes, changes, (base, mine, theirs) => {
        const local = edited(base, mine)
        const remote = edited(base, theirs)
        const one = merge3(base, local, remote)
        const other = merge3(base, remote, local)
        expect(one.meetings.length).toBe(other.meetings.length)
        expect(one.meetings.map((meeting) => meeting.size)).toEqual(other.meetings.map((meeting) => meeting.size))
        expect(one.text.replace(/\s+/g, '').length).toBe(other.text.replace(/\s+/g, '').length)
      }),
      { numRuns: 1000 },
    )
  })
})
describe('merge3 with one change made on both sides beside a copy of what it changed', () => {
  const cases: [string, string, string][] = [
    ['a\nb\nb\nc\n', 'A\nb\nc\n', 'a\nb\nc\n'],
    ['I went to the the shop today.\n', 'Yesterday I went to the shop today.\n', 'I went to the shop today.\n'],
    [
      '# Shop\n- [ ] milk\n- [ ] milk\n- [ ] eggs\n',
      '# Shopping\n- [ ] milk\n- [ ] eggs\n',
      '# Shop\n- [ ] milk\n- [ ] eggs\n',
    ],
    ['Intro.\n\nSame line.\nSame line.\n\nEnd.\n', 'Intro!\n\nSame line.\n\nEnd.\n', 'Intro.\n\nSame line.\n\nEnd.\n'],
    [
      '- [ ] milk\n- [ ] eggs\n',
      '- [ ] bread\n- [ ] milk\n- [ ] milk\n- [ ] eggs\n',
      '- [ ] milk\n- [ ] milk\n- [ ] eggs\n',
    ],
    ['# Log\nok\n', '# Log!\nok\nok\n', '# Log\nok\nok\n'],
  ]
  test.each(cases)('makes it once: %j', (base, local, remote) => {
    expect(merge3(base, local, remote).text).toBe(local)
    expect(merge3(base, remote, local).text).toBe(local)
  })
})
describe('mergedOn', () => {
  test.each([
    ['a line, and then more', 'base\n', 'base\ntyped\n', 'base\ntyped\nmore\n', 'base\ntyped\nmore\n'],
    ['the same read the other way', 'base\n', 'base\ntyped\nmore\n', 'base\ntyped\n', 'base\ntyped\nmore\n'],
    ['in a line', '# T\n\nalpha\n', '# T\n\nalpha typed\n', '# T\n\nalpha typed more\n', '# T\n\nalpha typed more\n'],
    [
      'a passage',
      'b\n',
      'b\nsome long words here\n',
      'b\nsome long words here and more\n',
      'b\nsome long words here and more\n',
    ],
    ['a line in common, then each its own', 'b\n', 'b\none\nmine\n', 'b\none\ntheirs\n', 'b\none\nmine\ntheirs\n'],
    ['more written before', 'b\n', 'b\ntyped\n', 'b\nmore\ntyped\n', 'b\nmore\ntyped\n'],
    [
      'in the middle of what the other wrote',
      'b\n',
      'b\ntyped words\n',
      'b\nfirst typed words last\n',
      'b\nfirst typed words last\n',
    ],
    ['the same word on both', 'x\n', 'x\nsame\n', 'x\nsame\n', 'x\nsame\n'],
    ['a line among others', 'b\n', 'b\nmilk\neggs\n', 'b\nbread\nmilk\n', 'b\nbread\nmilk\neggs\n'],
  ])('%s: once', (_, base, local, remote, out) => {
    expect(mergedOn(base, local, remote)).toBe(out)
  })
  test.each([
    ['words apart', 'a\n\nb\n', 'a\nmine\n\nb\n', 'a\n\nb\ntheirs\n', 'a\nmine\n\nb\ntheirs\n'],
    ['two things at one point', 'x\n', 'x\nmilk\n', 'x\neggs\n', 'x\nmilk\neggs\n'],
    ['a deletion', 'one\ntwo\n', 'one\n', 'one\ntwo\nthree\n', 'one\nthree\n'],
  ])('%s: as any merge', (_, base, local, remote, out) => {
    expect(mergedOn(base, local, remote)).toBe(out)
    expect(merge3(base, local, remote).text).toBe(out)
  })
  test('words typed anywhere, the other side going on from them, are there once', () => {
    let seed = 7
    const next = (under: number) => {
      seed = (seed * 48271) % 2147483647
      return seed % under
    }
    const lines = Array.from({ length: 12 }, (_, at) => `line ${at} of the note`)
    for (let round = 0; round < 300; round += 1) {
      const base = `${lines.join('\n')}\n`
      const at = base.indexOf('\n', next(base.length - 2))
      const typed = next(2) ? `\nTYPED${round}` : ` TYPED${round}`
      const local = base.slice(0, at) + typed + base.slice(at)
      const further = next(2) ? ` and on ${round}` : `\nand on ${round}`
      const remote = base.slice(0, at) + typed + further + base.slice(at)
      for (const [one, other] of [
        [local, remote],
        [remote, local],
      ]) {
        const out = mergedOn(base, one!, other!)
        expect(out, `${JSON.stringify(typed)} ${JSON.stringify(further)}`).toBe(remote)
      }
    }
  })
})
describe('mergedOn takes nothing from either side', () => {
  test.each([
    ['- https://example.com/one', '- https://example.com/two'],
    ['- appointment with doctor Meier on Monday', '- appointment with doctor Huber on Monday'],
    ['| 2026-12-23 Zurich | 12 |', '| 2026-12-23 Zurich | 15 |'],
  ])('two lines that begin alike stay two lines: %s', (mine, theirs) => {
    expect(mergedOn('x\n', `x\n${mine}\n`, `x\n${theirs}\n`)).toBe(`x\n${mine}\n${theirs}\n`)
  })
  test('a line both sides changed alike keeps that change once, with a word each added anywhere', () => {
    const base = ['carry', 'the', 'parcel', 'home']
    const put = (row: readonly string[], at: number, words: readonly string[], gone = 0) => [
      ...row.slice(0, at),
      ...words,
      ...row.slice(at + gone),
    ]
    const text = (row: readonly string[]) => `first\n- ${row.join(' ')}\nlast\n`
    const alike = [0, 1, 2, 3, 4].flatMap((at) => [
      put(base, at, ['tomorrow']),
      put(base, at, [], 1),
      put(base, at, ['tomorrow'], 1),
    ])
    const wrong: unknown[] = []
    for (const both of alike) {
      const places = [...both.keys(), both.length]
      for (const at of places) {
        const mine = put(both, at, ['mine'])
        for (const place of places.filter((one) => one !== at)) {
          const theirs = put(both, place, ['theirs'])
          const each = at < place ? put(theirs, at, ['mine']) : put(mine, place, ['theirs'])
          for (const [other, due] of [
            [both, mine],
            [theirs, each],
          ] as const) {
            const said = [mergedOn(text(base), text(mine), text(other)), mergedOn(text(base), text(other), text(mine))]
            if (said.some((one) => one !== text(due))) wrong.push([mine, other, said])
          }
        }
      }
    }
    expect([wrong.length, ...wrong.slice(0, 5)]).toEqual([0])
  })
  test.each([
    ['a mark at the end', '- see a.example/x\n', '-\n', 'We plan it.\n', 'We plan it.\n'],
    [
      'a line beside the one that changed',
      '- the\n- call the shop on Monday\n',
      '- the Monday\n',
      '- the\n- call shop on Monday\n',
      '- the Monday\n',
    ],
    [
      'a word after one that was replaced',
      'call Meier today\n',
      'call Huber today\n',
      'call Meier again today\n',
      'call Huber again today\n',
    ],
    [
      'a line like one that went, among as many others',
      'one two three four\n- [ ] milk\n  - eggs\n',
      'two three four\n- [ ] milk\n  - eggs\n',
      '# new line\none two three five\n  - eggs\nlast line of it\n',
      '# new line\ntwo three five\n  - eggs\nlast line of it\n',
    ],
    [
      'the line most like it, where one like it went',
      '- [ ] call Anna about the plan\n- [ ] call Bob about the plan\n',
      '- [ ] call Bob about the new plan\n',
      '- [ ] call Bob about the plan\n',
      '- [ ] call Bob about the new plan\n',
    ],
    [
      'a word beside a line written anew',
      'one\ntwo three\n\nfour five six\nseven eight\n',
      'two three\n- nine ten\n\nzero five six\n',
      'one\ntwo three\n\nfour five six\nseven eight eleven\n\ttwelve\n',
      'two three\n- nine ten\n\nzero five six\neleven\n\ttwelve\n',
    ],
  ])('a word is taken for the same only in its place: %s', (_, base, local, remote, out) => {
    expect(mergedOn(base, local, remote)).toBe(out)
    expect(mergedOn(base, remote, local)).toBe(out)
  })
  test.each([
    ['an indent', '- milk\n- eggs\n', '- bread\n- eggs\n', '- milk\n  - eggs\n', '- bread\n  - eggs\n'],
    ['an empty line', 'one\ntwo\n', 'uno\ntwo\n', 'one\n\ntwo\n', 'uno\n\ntwo\n'],
    ['an empty line before a line that went', 'a\nb\nc\n', 'a\nc\n', 'a\n\nb\nc\n', 'a\n\nc\n'],
    [
      'an empty line above it',
      '# Head\none\nlast\n',
      '# Head\none more\nlast\n',
      '# Head\n\none\nlast\n',
      '# Head\n\none more\nlast\n',
    ],
    ['an empty line below the first one', 'a\nb\n', 'b\n', 'a\n\nb\n', '\nb\n'],
    ['an equal line', '- [ ] \n- [ ] \n', '- [ ] milk\n- [ ] \n', '- [ ] \n- [ ] bread\n', '- [ ] milk\n- [ ] bread\n'],
  ])('%s stays beside a line the other side changed', (_, base, local, remote, out) => {
    expect(mergedOn(base, local, remote)).toBe(out)
    expect(mergedOn(base, remote, local)).toBe(out)
  })
  test.each(['\n', '\n\n'])(
    'a line both sides moved alike stands once, with what each added elsewhere: %j between',
    (gap) => {
      const base = ['one', 'two', 'three'].map((word) => `${word} line of the note`)
      const without = (lines: readonly string[], line: string) => lines.filter((one) => one !== line)
      const put = (lines: readonly string[], at: number, line: string) => [
        ...lines.slice(0, at),
        line,
        ...lines.slice(at),
      ]
      const orders = base.flatMap((line) => [0, 1, 2].map((at) => put(without(base, line), at, line)))
      const added = (order: readonly string[], own: string) => [order, ...[0, 1, 2, 3].map((at) => put(order, at, own))]
      const text = (lines: readonly string[]) => `${lines.join(gap)}\n`
      const wrong: unknown[] = []
      for (const order of orders) {
        for (const [index, mine] of added(order, 'call Anna').entries()) {
          for (const [place, theirs] of added(order, 'buy milk').entries()) {
            if (index === place && index > 0) continue
            const said = mergedOn(text(base), text(mine), text(theirs)).split('\n').filter(Boolean)
            const owed = new Set([...mine, ...theirs])
            if (said.length !== owed.size || said.some((line) => !owed.has(line))) wrong.push([mine, theirs, said])
          }
        }
      }
      expect([wrong.length, ...wrong.slice(0, 5)]).toEqual([0])
    },
  )
  const baseOf = (lines: number, ending: boolean) => {
    const made = Array.from({ length: lines }, (_, at) => `b${at}x`).join('\n')
    return ending ? `${made}\n` : made
  }
  test.each([
    ['a line break first, the other side a line', 'a\n', 'a\n\nmine\n', 'a\nfoo\n'],
    ['the same with a heading', 'base\n', 'base\n\nmine\n', 'base\n# Agent heading\n'],
  ])('%s', (_, base, local, remote) => {
    const out = mergedOn(base, local, remote)
    expect(out).toBe(merge3(base, local, remote).text)
  })
  test.each([
    ['a number', 'x y', 'x 5 y', 'x 50 y'],
    ['a short word another starts with', 'x y', 'x no y', 'x not sure y'],
    ['a word another ends with', 'x y', 'x art y', 'x start y'],
    ['a passage inside a longer word', 'x y', 'x wordsmith y', 'x a wordsmithing y'],
  ])("a reader's word is theirs: %s", (_, base, local, remote) => {
    expect(mergedOn(base, local, remote)).toBe(merge3(base, local, remote).text)
  })
  test.each([
    ['a whole word first', 'x y', 'x no y', 'x no way y', 'x no way y'],
    ['a whole word last', 'x y', 'x way y', 'x no way y', 'x no way y'],
    ['a whole line', 'x\n', 'x\nmilk\n', 'x\nmilk\neggs\n', 'x\nmilk\neggs\n'],
    ['words ending in a mark', 'x y', 'x - y', 'x - b y', 'x - b y'],
  ])('what is whole is said once: %s', (_, base, local, remote, out) => {
    expect(mergedOn(base, local, remote)).toBe(out)
  })
  test('words taken out of what the other side went on from come back', () => {
    expect(mergedOn('b\n', 'b\ntyped\n', 'b\ntyped more\n')).toBe('b\ntyped more\n')
  })
  test('against merge3 over many shapes: no insert lost, no deletion undone, no doubling', () => {
    let seed = 20261104
    const next = (under: number) => {
      seed = (seed * 48271) % 2147483647
      return seed % under
    }
    let word = 0
    const fresh = () => `T${(word += 1)}z`
    const shapes = [
      (one: string) => one,
      (one: string) => `\n${one}`,
      (one: string) => ` ${one}`,
      (one: string) => `${one} `,
      (one: string) => `${one}\n`,
      (one: string) => `\n${one}\n`,
      (one: string) => `# ${one}\n`,
    ]
    const shaped = (one: string) => shapes[next(shapes.length)]!(one)
    const edit = (text: string, into: Set<string>, gone: Set<string>) => {
      let out = text
      for (let times = next(3) + 1; times > 0; times -= 1) {
        const lines = out.split('\n')
        if (next(4) === 0 && lines.length > 2) {
          const at = next(lines.length - 1)
          const line = lines[at]!
          if (/^b\d+x$/.test(line)) gone.add(line)
          lines.splice(at, 1)
          out = lines.join('\n')
          continue
        }
        const token = fresh()
        into.add(token)
        const at = next(2) ? out.length : out.indexOf('\n', next(Math.max(out.length, 1)))
        const point = at < 0 ? out.length : at
        out = out.slice(0, point) + shaped(token) + out.slice(point)
      }
      return out
    }
    const count = (text: string, token: string) => text.split(token).length - 1
    let goneOn = 0
    for (let round = 0; round < 40_000; round += 1) {
      const base = baseOf(next(8) + 1, next(4) !== 0)
      const inLocal = new Set<string>()
      const inRemote = new Set<string>()
      const gone = new Set<string>()
      const local = edit(base, inLocal, gone)
      const onward = next(2) === 0
      if (onward) goneOn += 1
      const remote = onward ? edit(local, inRemote, gone) : edit(base, inRemote, gone)
      const told = `${JSON.stringify(base)} ${JSON.stringify(local)} ${JSON.stringify(remote)}`
      for (const [one, other] of [
        [local, remote],
        [remote, local],
      ] as const) {
        const out = mergedOn(base, one, other)
        const reference = merge3(base, one, other).text
        for (const token of [...inLocal, ...inRemote]) {
          const here = count(out, token)
          const there = count(reference, token)
          if ((there > 0 && here === 0) || here > Math.max(there, 1)) {
            expect.fail(`${token}: ${here} here, ${there} in merge3, in ${told}`)
          }
          if (onward && inLocal.has(token) && here > 1 && remote.includes(token)) {
            const wholeRemote = count(remote, token)
            if (wholeRemote === 1 && there <= 1) expect.fail(`${token} doubled in ${told}`)
          }
        }
        for (const line of gone) {
          if (count(reference, line) === 0 && count(out, line) > 0) {
            expect.fail(`${line} came back in ${told}`)
          }
        }
      }
    }
    expect(goneOn).toBeGreaterThan(15_000)
  }, 120_000)
})
