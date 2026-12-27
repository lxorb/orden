import { expect, test } from 'vitest'
import { diverge, mergedOn } from '../src/api'

const orders = (pieces: readonly string[]): string[][] => [
  [],
  ...pieces.flatMap((one) => orders(pieces.filter((other) => other !== one)).map((rest) => [one, ...rest])),
]
const LINES = orders(['- milk', '- some long line of words', 'Call Anna'])
const WORDS = orders(['bitter', 'litter', 'smart'])
const linesOf = (pieces: readonly string[]) => pieces.map((one) => `${one}\n`).join('')
const lineOf = (pieces: readonly string[]) => ['x', ...pieces, 'y'].join(' ')
const SAME = { local: 1, remote: 1 }
type Three = [base: string[], mine: string[], theirs: string[]]
const threes = (all: string[][]): Three[] =>
  all.flatMap((base) => all.flatMap((mine) => all.map((theirs): Three => [base, mine, theirs])))
const changedAgain = (all: string[][], shown: (pieces: readonly string[]) => string) =>
  threes(all).flatMap((three) => {
    const [base, mine, theirs] = three.map(shown) as [string, string, string]
    const once = mergedOn(base, mine, theirs)
    return [mine, theirs].flatMap((side) => (mergedOn(base, once, side) === once ? [] : [[base, once, side]]))
  })
const lostOrTwice = ([base, mine, theirs]: Three, said: readonly string[]) =>
  [...new Set([...mine, ...theirs])].some((one) => {
    const [first, last] = [said.indexOf(one), said.lastIndexOf(one)]
    if (first < 0) return !base.includes(one) || (mine.includes(one) && theirs.includes(one))
    const held = (other: string) => [base, mine, theirs].every((side) => side.includes(other))
    return first !== last && !said.slice(first + 1, last).some(held)
  })

test('of two copies of a few lines each line stands that both have or one wrote, twice only on two sides of a line all have, and one that a side erased is gone (lxorb/orden-issues#3195)', () => {
  const wrong = threes(LINES).filter((three) => {
    const said = mergedOn(...(three.map(linesOf) as [string, string, string]))
      .split('\n')
      .filter(Boolean)
    const [base, ...sides] = three
    const erased = base.some((one) => said.includes(one) && !sides.every((side) => side.includes(one)))
    return erased || lostOrTwice(three, said)
  })
  expect(wrong).toEqual([])
})
test('of two copies of a line each word stands that both have or one wrote, twice only on two sides of a word all have (lxorb/orden-issues#3195)', () => {
  const wrong = threes(WORDS).filter((three) =>
    lostOrTwice(three, mergedOn(...(three.map(lineOf) as [string, string, string])).split(' ')),
  )
  expect(wrong).toEqual([])
})
const TODO = ['# Week', '- Monday', '- Tuesday', '- Wednesday']
const MOVED = orders(TODO).filter((order) => order.length === TODO.length)
const NOTES: [string, string, string[], string[][]][] = [
  ['a list both moved alike', '\n', TODO, MOVED],
  ['a list with blank lines both moved alike', '\n\n', TODO, MOVED],
  ['code', '\n', ['```', 'one {', '  work()', '}', 'two {', '  work()', '}', '```'], []],
  ['lines of marks', '\n', ['one', '---', 'two', '---', '| --- |', 'three', '---'], []],
]
const ADDED = [
  ['  - run', '  - run'],
  ['  - call Anna', '  - buy milk'],
] as const
const put = <T>(all: readonly T[], at: number, ...more: T[]) => [...all.slice(0, at), ...more, ...all.slice(at)]
test.each(NOTES)(
  'a line each side adds anywhere stands where it was added, the same one too: %s (lxorb/orden-issues#3195)',
  (_, gap, base, moved) => {
    const shown = (rows: readonly string[]) => `${rows.join(gap)}\n`
    const wrong: unknown[] = []
    for (const rows of [base, ...moved])
      for (const [one, other] of ADDED)
        for (const at of [...rows.keys()].map((row) => row + 1))
          for (const to of [...rows.keys()].map((row) => row + 1)) {
            const [mine, theirs] = [put(rows, at, one), put(rows, to, other)]
            const both = at < to ? put(theirs, at, one) : put(mine, to + Number(at === to), other)
            const due = shown(at === to && one === other ? mine : both)
            const said = mergedOn(shown(base), shown(mine), shown(theirs))
            if (said !== due) wrong.push([shown(mine), shown(theirs), said])
          }
    expect([wrong.length, ...wrong.slice(0, 5)]).toEqual([0])
  },
)
const often = (all: readonly string[], one: string) => all.filter((other) => other === one).length
const between = (rows: readonly string[]) => ['top', ...rows, 'last', ''].join('\n')
const REPEATED = ['}', '  }', '  return']
const added = (rows: string[], many: number): string[][] =>
  many
    ? added(rows, many - 1).flatMap((all) => REPEATED.flatMap((one) => [...all, ''].map((_, at) => put(all, at, one))))
    : [rows]
const placesIn = ([first, ...rest]: readonly string[], side: readonly string[]): string[][][] =>
  first === undefined
    ? [[[...side]]]
    : side.flatMap((one, at) =>
        one === first ? placesIn(rest, side.slice(at + 1)).map((places) => [side.slice(0, at), ...places]) : [],
      )
test('of lines that repeat none is lost however the two copies are read, a side merged in once more changes nothing, and what was not sure is not called clean (lxorb/orden-issues#3195)', () => {
  const wrong: unknown[] = []
  let unsure = 0
  for (const base of [['}'], ['  }', '}'], ['}', '}']]) {
    const sides = [0, 1, 2].flatMap((many) => added(base, many))
    const each = [...new Map(sides.map((side) => [between(side), side])).values()]
    for (const [mine, theirs] of each.flatMap((one) => each.map((other) => [one, other] as const))) {
      const [was, here, there] = [between(base), between(mine), between(theirs)]
      let doubts = 0
      const said = mergedOn(was, here, there, () => doubts++)
      const owed = (one: string, left: string[][], right: string[][]) =>
        left.reduce((sum, all, at) => sum + Math.max(often(all, one), often(right[at] ?? [], one)), often(base, one))
      const whole = placesIn(base, mine).some((left) =>
        placesIn(base, theirs).some((right) =>
          REPEATED.every((one) => often(said.split('\n'), one) >= owed(one, left, right)),
        ),
      )
      const [one, other] = [diverge(was, here, there, SAME), diverge(was, there, here, SAME)]
      const stays = [here, there].every((side) => mergedOn(was, said, side) === said)
      const told = !doubts || one.verdict !== 'clean'
      if (!whole || !stays || !told || one.resolution !== other.resolution) wrong.push([was, here, there, said])
      unsure += doubts
    }
  }
  expect([wrong.length, ...wrong.slice(0, 5)]).toEqual([0])
  expect(unsure).toBeGreaterThan(0)
})
test('lines of code each side adds beside the same ones all stand, with every brace (lxorb/orden-issues#3195)', () => {
  const code = ['one {', '  return', '}', '', 'two {', '  return', '  if (it) {', '    go()', '  }', '}', '']
  const more = ['  if (other) {', '    stop()', '  }']
  const text = (rows: readonly string[]) => rows.join('\n')
  for (const [under, above, lines] of [
    [4, 1, more],
    [3, 2, ['  return']],
  ] as const) {
    const [mine, theirs] = [put(code, under, '  return'), put(code, above, ...lines)]
    const both = text(put(mine, above, ...lines))
    expect(mergedOn(text(code), text(mine), text(theirs))).toBe(both)
    expect(mergedOn(text(code), text(theirs), text(mine))).toBe(both)
  }
})
test('a block that one side moves goes as a whole, with the line the other edits (lxorb/orden-issues#3195)', () => {
  const code = [
    ['one {', '  work()', '}'],
    ['two {', '  rest()', '}'],
    ['three {', '  work()', '  return', '}'],
  ]
  const text = (blocks: readonly string[][]) => `${blocks.flat().join('\n')}\n`
  const pairs = [...code.keys()].flatMap((from) => [...code.keys()].map((to) => [from, to] as const))
  const wrong = pairs.flatMap(([from, to]) => {
    const moved = (blocks: string[][]) =>
      put([...blocks.slice(0, from), ...blocks.slice(from + 1)], to, ...blocks.slice(from, from + 1))
    const again = (row: string) => row.replace(/\w+/, '$& again')
    const edits = code.flatMap((rows, block) =>
      rows.slice(0, -1).map((_, at) => {
        const edited = rows.map((row, place) => (place === at ? again(row) : row))
        return code.map((one, place) => (place === block ? edited : one))
      }),
    )
    return edits.flatMap((edited) => {
      const [one, other] = [text(moved(code)), text(edited)]
      const said = [mergedOn(text(code), one, other), mergedOn(text(code), other, one)]
      return said.every((merge) => merge === text(moved(edited))) ? [] : [[one, other, ...said]]
    })
  })
  expect([wrong.length, ...wrong.slice(0, 3)]).toEqual([0])
})
const GO = ['one {', '  go()', '}', 'two {', '  go()', '}']
test.each([
  ['a task', ['- [ ] shop', '- [ ] run', '- [ ] shop'], [2, '- [ ] shop bread'], [0, '- [ ] shop milk']],
  ['a line of code taken away', GO, [4], [1]],
  ['a line of code with more in it', GO, [4, '  go() // a'], [1, '  go() // b']],
] as [string, string[], [number, string?], [number, string?]][])(
  'of the same line in two places each side changes its own: %s (lxorb/orden-issues#3195)',
  (_, base, one, other) => {
    const changed = (rows: string[], [at, now]: [number, string?]) =>
      rows.map((row, place) => (place === at ? now : row))
    const shown = (rows: readonly (string | undefined)[]) => rows.flatMap((row) => (row ? `${row}\n` : [])).join('')
    const [mine, theirs] = [shown(changed(base, one)), shown(changed(base, other))]
    const both = shown(base.map((row, at) => (at === one[0] ? one[1] : at === other[0] ? other[1] : row)))
    expect(mergedOn(shown(base), mine, theirs)).toBe(both)
    expect(mergedOn(shown(base), theirs, mine)).toBe(both)
  },
)
test('what a side wrote is missing from no merge that is called clean, neither a word nor a line (lxorb/orden-issues#3195)', () => {
  const [task, milk, bread] = ['- [ ] shop\n', '- [ ] shop milk\n', '- [ ] shop bread\n']
  const torn: string[][] = [
    [task + task, milk + task, task + bread],
    [task + task, task + bread, milk + task],
  ]
  for (const [base = '', one = '', other = ''] of torn) {
    const { verdict, resolution } = diverge(base, one, other, SAME)
    expect(verdict === 'clean').toBe(resolution === milk + bread)
  }
  const [run, tea] = ['- very the run run very\n# the very\n', '# milk milk milk run\n']
  for (const [base, one, other, wrote, times] of [
    [
      '- v15 v18 v4 v20\n# v23\n',
      '- v15 v18 v4 v20\n- v38 v6 v39 v23\n# v8 v23\n',
      '- v19 v1\n- v15 v18 v4 v20\n# v8 v23\n',
      'v23',
      2,
    ],
    ['- very run run very\n# the very\n', `the run the run\n${run}- [ ] milk milk\n`, run + tea, 'the', 4],
  ] as const) {
    const said = mergedOn(base, one, other)
    expect(often(said.split(/\s+/), wrote)).toBe(times)
  }
})
test('a side that is merged in once more changes nothing, but where both put the same three into other orders (lxorb/orden-issues#3195)', () => {
  expect(changedAgain(LINES, linesOf)).toHaveLength(12)
  expect(changedAgain(WORDS, lineOf)).toHaveLength(6)
})
test('two devices that merge the same two copies of one time read the same (lxorb/orden-issues#3195)', () => {
  const wrong = threes(LINES).filter((three) => {
    const [base, mine, theirs] = three.map(linesOf) as [string, string, string]
    const [here, there] = [diverge(base, mine, theirs, SAME), diverge(base, theirs, mine, SAME)]
    return here.verdict !== there.verdict || here.resolution !== there.resolution
  })
  expect(wrong).toEqual([])
})
