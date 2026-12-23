import { expect, test } from 'vitest'
import { diverge } from '../src/diverge'
import { ancestorOf, mergedOn } from '../src/merge3'

const long = (text: string) => text.replace(/alpha|bravo|charlie|delta/g, (word) => word.repeat(4))
const NOTE = long('alpha bravo\n\ncharlie delta\n')
const SHORT: ((word: string) => string)[] = [
  () => 'alpha bravo\n\ncharlie delta\n',
  () => 'bravo\n\ncharlie delta\n',
  () => 'charlie delta\n',
  () => 'alpha bravo\n',
  () => '',
  (word) => `${word} alpha bravo\n\ncharlie delta\n`,
  (word) => `alpha ${word} bravo\n\ncharlie delta\n`,
  (word) => `alpha bravo ${word}\n\ncharlie delta\n`,
  (word) => `alpha bravo\n\ncharlie delta ${word}\n`,
  (word) => `${word} bravo\n\ncharlie delta\n`,
  (word) => `${word}\n\ncharlie delta\n`,
  (word) => `alpha bravo\n\n${word}\n\ncharlie delta\n`,
]
const EDITS = SHORT.map((edit) => (word: string) => long(edit(word)))
test('words two people each wrote for themselves are no passage both kept, common words and all', () => {
  const written: [root: string, account: string, mine: string, theirs: string][] = [
    ['- [ ] call Anna\n- [ ] call Ben\n', '', '- [ ] call Anna\n- [ ] call Ben today\n', '- [ ] call Tom\n'],
    [
      'Meet the team and the board on Monday\n',
      '',
      'Meet the team and the board on Monday at ten\n',
      'Buy the milk and the bread\n',
    ],
    [
      '# Week\n\nThe meeting with the client is on Friday.\n',
      '# Week\n',
      '# Week\n\nThe meeting with the client is on Friday at two.\n',
      '# Week\n\nThe dentist is on Thursday.\n',
    ],
  ]
  for (const [root, account, mine, theirs] of written) expect(ancestorOf(root, account, mine, theirs)).toBe(account)
})
test('a word of one line that two sides keep stands once, whatever each cuts and types around it', () => {
  const BASE = ['alpha', 'bravo', 'charlie']
  const sides = (typed: readonly [string, string]) =>
    [0, 1, 2, 3, 4, 5, 6, 7].flatMap((cut) => {
      const kept = BASE.filter((_, at) => !(cut & (1 << at)))
      const places = Array.from({ length: kept.length + 1 }, (_, at) => at)
      return places.flatMap((one) =>
        places
          .filter((other) => other >= one)
          .map((other) => {
            const [before, between, after] = [kept.slice(0, one), kept.slice(one, other), kept.slice(other)]
            return [...before, typed[0], ...between, typed[1], ...after]
          }),
      )
    })
  const broken: string[] = []
  for (const mine of sides(['kilo', 'lima'])) {
    for (const theirs of sides(['romeo', 'sierra'])) {
      const said = mergedOn(BASE.join(' '), mine.join(' '), theirs.join(' '))
      const owed = [...mine, ...theirs].filter(
        (word) => !BASE.includes(word) || (mine.includes(word) && theirs.includes(word)),
      )
      const words = said.split(/\s+/).filter(Boolean)
      const once = new Set(words).size === words.length
      if (!once || !owed.every((word) => words.includes(word))) broken.push(JSON.stringify([mine, theirs, said]))
    }
  }
  expect(broken.slice(0, 3)).toEqual([])
}, 60_000)
interface Side {
  account: string
  root: string
  text: string
  at: number
  kept: readonly string[]
}
function met(side: Side, remote: string, at: number, mine: boolean): Side {
  const base = ancestorOf(side.root, side.account, side.text, remote)
  const { resolution, overlaps, settled } = diverge(base, side.text, remote, { local: side.at, remote: at })
  const text = resolution ?? (mine ? side.text : remote)
  const lost = resolution === null || settled === 'both' || overlaps.length > 0
  const kept = lost ? [...side.kept, side.text, remote] : side.kept
  return { account: remote, root: ancestorOf(base, remote, text), text, at: side.at, kept }
}
test('after one changes a note and two who changed it too take that in and meet, no word stands twice and none is lost, whatever each did', () => {
  const words = (text: string) => text.split(/\s+/).filter(Boolean)
  const broken: string[] = []
  for (const first of EDITS) {
    for (const second of EDITS) {
      for (const third of EDITS) {
        for (const [mine, newer] of [
          [true, 0],
          [true, 2],
          [false, 0],
          [false, 2],
        ] as const) {
          const account = first('xray')
          const side = (text: string, at: number) =>
            met({ account: NOTE, root: NOTE, text, at, kept: [] }, account, 1, true)
          const [one, other] = [side(second('lima'), 2 + newer), side(third('romeo'), 3)]
          const end = met(one, other.text, other.at, mine)
          const there = words(end.text)
          const all = [end.text, ...end.kept, ...other.kept].flatMap(words)
          const doubled = there.filter((word, at) => there.indexOf(word) !== at)
          const lost = [...words(one.text), ...words(other.text)].filter(
            (word) => ['xray', 'lima', 'romeo'].includes(word) && !all.includes(word),
          )
          if (doubled.length || lost.length) broken.push(JSON.stringify([account, one, other, end.text]))
        }
      }
    }
  }
  expect(broken.slice(0, 3)).toEqual([])
}, 60_000)
