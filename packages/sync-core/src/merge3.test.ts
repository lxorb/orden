import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { changes, edited, note } from '../test/markdown'
import { analyse, sharedOf } from './merge3'
import { mergedOn } from './merged-on'

describe('analyse', () => {
  test('replacements that overlap meet', () => {
    const base = 'I will see the big cat today.'
    const local = 'I will see the small dog today.'
    const remote = 'I will see the big lion today.'
    const [meeting] = analyse(base, local, remote).meetings
    expect(meeting?.base.from).toBeLessThanOrEqual(base.indexOf('big'))
    expect(meeting?.local.length).toBeGreaterThan(0)
    expect(meeting?.remote.length).toBeGreaterThan(0)
  })
  test('one passage put back at one point by both sides, worded apart, is kept from both (#2351)', () => {
    const base = 'Intro.\n\nOutro.\n'
    const passage = 'We ship on Monday after the review, with milk and eggs.\n\n'
    const other = passage.replace('Monday', 'Tuesday')
    const local = `Intro.\n\n${passage}Outro.\n`
    const remote = `Intro.\n\n${other}Outro.\n`
    expect(analyse(base, local, remote).meetings).toEqual([])
    expect(mergedOn(base, local, remote)).toBe(`Intro.\n\n${passage}${other}Outro.\n`)
  })
  test('an insertion strictly inside a span the other replaced meets it', () => {
    expect(analyse('one two three', 'one tw-o three', 'one 2 three').meetings).toHaveLength(1)
  })
  test('the size is what both sides wrote plus the ancestor they cover', () => {
    const [meeting] = analyse('a cat b', 'a dog b', 'a cow b').meetings
    const written = [...(meeting?.local ?? []), ...(meeting?.remote ?? [])].reduce(
      (sum, edit) => sum + edit.insert.length,
      0,
    )
    expect(meeting?.size).toBe(written + ((meeting?.base.to ?? 0) - (meeting?.base.from ?? 0)))
  })
  test('never cuts a pair: an emoji changed on one side, a word on the other', () => {
    expect(mergedOn('a 😀 b c', 'a 😃 b c', 'a 😀 b d')).toBe('a 😃 b d')
  })
  test('property: a side nobody else changed is taken as it is', () => {
    fc.assert(
      fc.property(note, changes, (base, mine) => {
        const local = edited(base, mine)
        expect(mergedOn(base, local, base)).toBe(local)
        expect(mergedOn(base, base, local)).toBe(local)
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
        expect(analyse(base, local, remote).meetings).toEqual([])
        expect(mergedOn(base, local, remote)).toBe(`${edited(first, mine)}${separator}${edited(second, theirs)}`)
      }),
      { numRuns: 1000 },
    )
  })
  test('property: the same edits meet whichever side is local', () => {
    fc.assert(
      fc.property(note, changes, changes, (base, mine, theirs) => {
        const local = edited(base, mine)
        const remote = edited(base, theirs)
        const one = analyse(base, local, remote)
        const other = analyse(base, remote, local)
        expect(one.meetings.length).toBe(other.meetings.length)
        expect(one.meetings.map((meeting) => meeting.size)).toEqual(other.meetings.map((meeting) => meeting.size))
      }),
      { numRuns: 1000 },
    )
  })
})
describe('mergedOn with one change made on both sides beside a copy of what it changed', () => {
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
    expect(mergedOn(base, local, remote)).toBe(local)
    expect(mergedOn(base, remote, local)).toBe(local)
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
      'a task joined to the one before, and deleted on the other side',
      '- [ ] milk\n- [ ] potatoes\n- [ ] eggs\n',
      '- [ ] milk potatoes\n- [ ] eggs\n',
      '- [ ] milk\n- [ ] eggs\n',
      '- [ ] milk\n- [ ] eggs\n',
    ],
    [
      'a task broken in two, and deleted on the other side',
      '- [ ] call Anna on Monday\n- [ ] eggs\n',
      '- [ ] call Anna\n- [ ] on Monday\n- [ ] eggs\n',
      '- [ ] eggs\n',
      '- [ ] eggs\n',
    ],
    [
      'a task joined to the one before, which the other side deleted, stays a task',
      '- [ ] milk\n- [ ] potatoes\n- [ ] eggs\n',
      '- [ ] milk potatoes\n- [ ] eggs\n',
      '- [ ] potatoes\n- [ ] eggs\n',
      '- [ ] potatoes\n- [ ] eggs\n',
    ],
    [
      'a cut from the middle of one line to the middle of a later one, in which the other side wrote',
      'We ship after the review.\n\n- milk\n- eggs for the party\n',
      'We ship for the party\n',
      'We ship after the review.\n\n- milk\n- eggs soon for the party\n',
      'We ship soon for the party\n',
    ],
    [
      'a line cut shorter, and deleted on the other side',
      '- call Anna on Monday\n- eggs\n',
      '- call Anna\n- eggs\n',
      '- eggs\n',
      '- eggs\n',
    ],
    [
      'a line of one word whose typo one side mended, and the other wrote more in',
      '- [ ] mlik\n- [ ] eggs\n',
      '- [ ] milk\n- [ ] eggs\n',
      '- [ ] mlik today\n- [ ] eggs\n',
      '- [ ] milk today\n- [ ] eggs\n',
    ],
    [
      'a task that got a word stays whole when the other side deleted it',
      '- [ ] pay rent\n- [ ] eggs\n',
      '- [ ] pay rent today\n- [ ] eggs\n',
      '- [ ] eggs\n',
      '- [ ] pay rent today\n- [ ] eggs\n',
    ],
    [
      'a line cut into the one before takes the word the other side wrote there with it',
      '- milk and bread today\n- eggs plan monday\n- shop\n',
      '- milk and bread monday\n- shop\n',
      '- milk and bread today\n- eggs plan early monday\n- shop\n',
      '- milk and bread early monday\n- shop\n',
    ],
    [
      'a line both sides wrote stands once, also when one wrote it in place of another',
      '- milk\n- eggs\n',
      '- milk\n- the new bread\n',
      '- milk\n- the new bread\n- eggs\n',
      '- milk\n- the new bread\n',
    ],
    [
      'an edited line the other side deleted stays whole, also when a line beside it got some of its words',
      '- send rent to the shop\n- send keys to the team\n',
      '- send rent to the shop and the milk\n',
      '- send rent to the shop\n- send soon keys to the team\n',
      '- send rent to the shop and the milk\n- send soon keys to the team\n',
    ],
    [
      'a line written anew is no edit, so an edit of the older line stays beside it',
      '- milk\n- eggs\n',
      '- milk\n- bread\n',
      '- milk\n- eggs and ham\n',
      '- milk\n- eggs and ham\n- bread\n',
    ],
    [
      'a task that was only ticked goes when the other side deleted it',
      '- [ ] pay rent\n- [ ] eggs\n',
      '- [x] pay rent\n- [ ] eggs\n',
      '- [ ] eggs\n',
      '- [ ] eggs\n',
    ],
    [
      'a short line that got a word its longer neighbour has',
      '- pay\n- shop\n',
      '- pay\n- fresh shop\n',
      '- shop pay\n- shop bread\n',
      '- shop pay\n- fresh shop bread\n',
    ],
    [
      'a line both joined with the one above, each cut elsewhere',
      'ship on Monday after the review\n- plan milk and call Meier\n- eggs\n',
      'ship on Monday after the review today milk and call Meier\n- eggs\n',
      'ship on Monday after milk and call Meier\n- eggs\n',
      'ship on Monday after today milk and call Meier\n- eggs\n',
    ],
    [
      'a short line whose one word the line above has too',
      'call Meier about the milk today\n- milk\n',
      'call Meier about the milk again\n- milk and eggs\n',
      'call Meier about milk today\n- fresh milk\n',
      'call Meier about milk again\n- fresh milk and eggs\n',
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
      'two three\n- nine ten\n\nzero five six\nseven eight eleven\n\ttwelve\n',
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
    ['a whole word first', 'x y', 'x no y', 'x no way y', 'x no way y'],
    ['a whole word last', 'x y', 'x way y', 'x no way y', 'x no way y'],
    ['a whole line', 'x\n', 'x\nmilk\n', 'x\nmilk\neggs\n', 'x\nmilk\neggs\n'],
    ['words ending in a mark', 'x y', 'x - y', 'x - b y', 'x - b y'],
  ])('what is whole is said once: %s', (_, base, local, remote, out) => {
    expect(mergedOn(base, local, remote)).toBe(out)
  })
  test('a line each side broke and wrote a word in has each word once, in order, whatever the places (lxorb/orden-issues#2857)', () => {
    const words = 'alpha bravo carol delta early fancy green hotel'.split(' ')
    const sides = (own: string, opening: string) =>
      [1, 2, 3, 4, 5, 6, 7].flatMap((broken) =>
        [0, 1, 2, 3, 4, 5, 6, 7, 8].map((at) => {
          const row = [...words.slice(0, at), own, ...words.slice(at)]
          const end = at <= broken ? broken + 1 : broken
          return `${opening}${row.slice(0, end).join(' ')}\n${opening}${row.slice(end).join(' ')}`
        }),
      )
    const wrong: unknown[] = []
    for (const opening of ['', '- ']) {
      for (const mine of sides('mine', opening)) {
        for (const theirs of sides('yours', opening)) {
          const said = mergedOn(opening + words.join(' '), mine, theirs).match(/[a-z]+/g) ?? []
          const left = said.filter((word) => words.includes(word))
          if (said.length !== words.length + 2 || left.join() !== words.join()) wrong.push([mine, theirs, said])
        }
      }
    }
    expect([wrong.length, ...wrong.slice(0, 5)]).toEqual([0])
  })
  test('a line cut at another place has each word once, however much each side wrote in it (lxorb/orden-issues#2857)', () => {
    const words = 'alpha bravo carol delta early fancy green hotel'.split(' ')
    const own = 'mango nylon olive penny quilt robin sugar tulip'
    const more = 'quiet zebra xenon wagon under tiger spoon river queue piano'
    const wrote = (text: string, broken: number) =>
      Array.from(
        { length: words.length + 1 },
        (_, at) =>
          words
            .map((word, here) => `${here === at ? `${text} ` : ''}${word}${here + 1 === broken ? '\n' : ' '}`)
            .join('') + (at === words.length ? text : ''),
      )
    const base = `${words.slice(0, 4).join(' ')}\n${words.slice(4).join(' ')}`
    const wrong = wrote(own, 6).flatMap((mine) =>
      wrote(more, 4).flatMap((theirs) => {
        const said = mergedOn(base, mine, theirs).match(/[a-z]+/g) ?? []
        const whole = said.length === 26 && said.filter((word) => words.includes(word)).join() === words.join()
        return whole ? [] : [[mine, theirs, said]]
      }),
    )
    expect(wrong).toEqual([])
  })
  test('a line written in place of several takes none the other side wrote in with it (lxorb/orden-issues#2857)', () => {
    const list = '- plan trip\n- call Anna about the flat\n- pay the rent\n- tasks for Monday\n- eggs\n'
    const wrote = (was: string, now: string) => mergedOn(list, '- trip on Monday\n- eggs\n', list.replace(was, now))
    expect(wrote('Anna', 'Anna Lee')).toBe('- call Anna Lee about the flat\n- trip on Monday\n- eggs\n')
    expect(wrote('rent\n', 'rent\n- buy bread\n').split('\n').sort()).toEqual([
      '',
      '- buy bread',
      '- eggs',
      '- trip on Monday',
    ])
  })
  test('a line one side made of two, by deleting what stood between, is two again where the other side wrote in between (lxorb/orden-issues#2857)', () => {
    const base = '# ship plan the Ideas\n\nA long paragraph about what comes next.\n'
    const joined = '# ship plan about what comes next.\n'
    const wrote = '# ship plan review the Ideas\n fresh\nA the long paragraph soon about what comes next.\n'
    for (const text of [mergedOn(base, joined, wrote), mergedOn(base, wrote, joined)]) {
      expect(text).toBe('# ship plan review\n fresh\nthe soon about what comes next.\n')
    }
    const list = '- Monday milk\n- Tuesday eggs\n'
    expect(mergedOn(list, '- Monday Tuesday eggs\n', '- Monday sour milk\n- bread\n- Tuesday eggs\n')).toBe(
      '- Monday sour\n- bread\n- Tuesday eggs\n',
    )
  })
  test.each([
    ['| Monday | milk |', '| Tuesday | eggs |', '| Monday | eggs |', '| Friday | bread |'],
    ['- [ ] Monday milk', '- [ ] Tuesday eggs', '- [ ] Monday eggs', '- [ ] Friday bread'],
    ['> Monday milk', '> Tuesday eggs', '> Monday eggs', '> Friday bread'],
  ])(
    'a line made of %s and %s stays one where the other side wrote only in between (lxorb/orden-issues#2857)',
    (first, second, joined, fresh) => {
      const [base, theirs] = [`${first}\n${second}\n`, `${first}\n${fresh}\n${second}\n`]
      expect(mergedOn(base, `${joined}\n`, theirs)).toBe(`${joined}\n${fresh}\n`)
    },
  )
  test('what both documents lack is in the base only where both texts have the words again (lxorb/orden-issues#3041)', () => {
    const pieces = (...list: [string, boolean][]) => list.map(([text, gone]) => ({ text, gone }))
    const torn = pieces(
      ['We ship', false],
      [' ', true],
      ['mk2z the', false],
      [' review', true],
      [' m', false],
      ['ilk\n', true],
    )
    const whole = 'We ship mk2z the review milk\n'
    expect(sharedOf(torn, whole, whole)).toBe(whole)
    expect(sharedOf(torn, whole, 'We ship mk2z the milk\n')).toBe('We ship mk2z the  milk\n')
    expect(sharedOf(pieces(['a\n\n', false], ['b\n\n', true], ['c\n', false]), 'a\n\nc\n', 'a\n\nb\n\nc\n')).toBe(
      'a\n\nc\n',
    )
  })
  test('words taken out of what the other side went on from come back', () => {
    expect(mergedOn('b\n', 'b\ntyped\n', 'b\ntyped more\n')).toBe('b\ntyped more\n')
  })
  test('over many shapes: no insert lost, no deletion undone but that of a line the other side edited, no doubling', () => {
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
    const count = (text: string, token: string) => text.split(/[\s#]+/).filter((one) => one === token).length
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
        for (const token of [...inLocal, ...inRemote]) {
          const due = Math.max(count(local, token), count(remote, token))
          const there = count(out, token)
          if (there < due || (!onward && there > due))
            expect.fail(`${token} is there ${String(there)} times in ${told}`)
        }
        for (const line of gone) {
          const edited = [local, remote].some((text) =>
            text.split('\n').some((part) => part.trim() !== line && count(part, line) > 0),
          )
          if (!edited && count(out, line) > 0) expect.fail(`${line} came back in ${told}`)
        }
      }
    }
    expect(goneOn).toBeGreaterThan(15_000)
  }, 120_000)
})
