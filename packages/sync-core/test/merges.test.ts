import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { parse } from 'yaml'
import { mergedOn } from '../src/merged-on'

const BASE = ['alpha', 'bravo']
interface Side {
  words: string[]
  cut: string[]
  typed: string[]
}
function everySide(one: string, two: string): Side[] {
  const out: Side[] = []
  for (const cut of [[], ['alpha'], ['bravo'], BASE]) {
    const kept = BASE.filter((word) => !cut.includes(word))
    out.push({ words: kept, cut, typed: [] })
    for (let at = 0; at <= kept.length; at++) {
      const [before, after] = [kept.slice(0, at), kept.slice(at)]
      out.push({ words: [...before, one, ...after], cut, typed: [one] })
      for (let to = 0; to <= after.length; to++) {
        const words = [...before, one, ...after.slice(0, to), two, ...after.slice(to)]
        out.push({ words, cut, typed: [one, two] })
      }
    }
  }
  return out
}
const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean)
const inOrder = (said: readonly string[], words: readonly string[]) => {
  const at = words.map((word) => said.indexOf(word)).filter((one) => one >= 0)
  return at.every((one, index) => index === 0 || one > (at[index - 1] ?? 0))
}
test.each([
  ['words of one line', ' ', ''],
  ['lines', '\n', '\n'],
  ['paragraphs', '\n\n', '\n'],
])(
  '%s that two sides typed and cut in every way are all there, whole, and merged again change nothing',
  (_, by, end) => {
    const text = (words: readonly string[]) => (words.length ? words.join(by) + end : '')
    const wrong: unknown[] = []
    for (const mine of everySide('kilo', 'lima')) {
      for (const theirs of everySide('romeo', 'sierra')) {
        const [base, local, remote] = [text(BASE), text(mine.words), text(theirs.words)]
        const merged = mergedOn(base, local, remote)
        const said = wordsIn(merged)
        const count = (word: string) => said.filter((one) => one === word).length
        const typed = [...mine.typed, ...theirs.typed]
        const left = BASE.filter((word) => !mine.cut.includes(word) && !theirs.cut.includes(word))
        const good =
          typed.every((word) => count(word) === 1) &&
          left.every((word) => count(word) > 0) &&
          !BASE.some((word) => mine.cut.includes(word) && theirs.cut.includes(word) && count(word) > 0) &&
          said.every((word) => typed.includes(word) || BASE.includes(word)) &&
          (by === ' ' ||
            (said.length === left.length + typed.length && inOrder(said, mine.words) && inOrder(said, theirs.words))) &&
          wordsIn(mergedOn(base, remote, local))
            .sort()
            .join() === [...said].sort().join() &&
          mergedOn(local, local, merged) === merged
        if (!good) wrong.push([base, local, remote, merged])
      }
    }
    expect(wrong).toEqual([])
  },
)
describe('every word and mark a side added is in the merge, as often as it added it, and nothing is made up', () => {
  const counted = (text: string) => {
    const out = new Map<string, number>()
    for (const [one] of text.matchAll(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu)) out.set(one, (out.get(one) ?? 0) + 1)
    return out
  }
  const wrongIn = (base: string, local: string, remote: string) => {
    const merged = mergedOn(base, local, remote)
    const [was, mine, theirs, said] = [base, local, remote, merged].map(counted) as [
      Map<string, number>,
      Map<string, number>,
      Map<string, number>,
      Map<string, number>,
    ]
    const lost = [...mine, ...theirs].some(([one, many]) => (said.get(one) ?? 0) < many - (was.get(one) ?? 0))
    const made = [...said.keys()].some((one) => !mine.has(one) && !theirs.has(one))
    return lost || made ? [[base, local, remote, merged]] : []
  }
  test('for all short texts', () => {
    const signs = ['a', 'b', '-', ' ', '\n']
    const texts = ['', ...signs, ...signs.flatMap((one) => signs.map((other) => one + other))]
    const wrong = texts.flatMap((base) =>
      texts.flatMap((mine) => texts.flatMap((theirs) => wrongIn(base, mine, theirs))),
    )
    expect(wrong).toEqual([])
  })
  test('property: for notes of a few lines whose words repeat', () => {
    const line = fc.array(fc.constantFrom('milk', 'eggs', 'the', '-', '*', 'rent,', '(two)', ''), { maxLength: 4 })
    const note = fc.array(line, { maxLength: 4 }).map((lines) => lines.map((words) => words.join(' ')).join('\n'))
    const cut = fc.tuple(fc.nat(60), fc.nat(9), note)
    const changed = (text: string, cuts: readonly (readonly [number, number, string])[]) =>
      cuts.reduce((out, [at, gone, come]) => out.slice(0, at) + come + out.slice(at + gone), text)
    const cuts = fc.array(cut, { maxLength: 2 })
    fc.assert(
      fc.property(note, cuts, cuts, (base, mine, theirs) => {
        expect(wrongIn(base, changed(base, mine), changed(base, theirs))).toEqual([])
      }),
      { numRuns: 3_000 },
    )
  })
})
test.each([
  ['a list', (words: string[]) => `tags: [${words.join(', ')}]`],
  ['a link', (words: string[]) => `see [[${words.join('|')}]] there`],
  ['strong words', (words: string[]) => `so **${words.join(' ')}** there`],
  ['a quote', (words: string[]) => `title: "${words.join(' ')}"`],
  ['one within another', ([one, ...words]: string[]) => `f(${one ?? ''}, g(${words.join(', ')}));`],
])('two changes inside the marks around %s leave them around it all', (_, shown) => {
  const lists = (words: string[], come: string) => [
    ...words.map((_one, at) => words.filter((_other, index) => index !== at)),
    ...words.map((one) => words.map((other) => (other === one ? come : other))),
    ...[...words, ''].map((_one, at) => [...words.slice(0, at), come, ...words.slice(at)]),
  ]
  const marks = (text: string) => text.replace(/\b(one|two|three|mine|theirs)\b|[\s,|]/g, '')
  const wrong = [['one'], ['one', 'two'], ['one', 'two', 'three']].flatMap((words) =>
    lists(words, 'mine').flatMap((mine) =>
      lists(words, 'theirs').flatMap((theirs) => {
        const merged = mergedOn(shown(words), shown(mine), shown(theirs))
        return marks(merged) === marks(shown(words)) ? [] : [[words, mine, theirs, merged]]
      }),
    ),
  )
  expect(wrong).toEqual([])
})
const table = (...rows: string[]) => `| do | when |\n| --- | --- |\n${rows.map((row) => `| ${row} |\n`).join('')}`
test.each([
  [
    'a line between them',
    '- Buy the milk today\n- Call: the garage tomorrow\n',
    '- Buy the milk today and Call: the garage tomorrow\n',
    '- Buy the fresh milk today\n- a new line\n- Call: the garage tomorrow\n',
    '- Buy the fresh milk today and\n- a new line\n- Call: the garage tomorrow\n',
  ],
  [
    'words in both, one of them cut out',
    '1. utkid ugpl\n1. viglddq xpx ynkgbt gdhs\n',
    '1. utkid viglddq xpx ynkgbt gdhs\n',
    '1. oyqtu utkid ugpl\n1. viglddq xpx ynkgbt pqyszi gdhs\n',
    '1. oyqtu utkid viglddq xpx ynkgbt pqyszi gdhs\n',
  ],
  [
    'other numbers',
    '1. wash the car\n2. feed the cat\n',
    '1. wash the car - feed the cat\n',
    '1. call Ann\n2. wash the red car\n3. feed the old cat\n',
    '1. call Ann\n2. wash the red car - feed the old cat\n',
  ],
  [
    'a box checked',
    '- [ ] wash the car\n- [ ] feed the cat\n',
    '- [ ] wash the car and feed the cat\n',
    '- [ ] wash the car\n- [x] feed the old cat\n',
    '- [ ] wash the car and feed the old cat\n',
  ],
  [
    'a cell',
    table('wash the car | today', 'feed the cat | tomorrow'),
    table('wash the car feed the cat | today tomorrow'),
    table('wash the red car | today', 'feed the cat | tomorrow'),
    table('wash the red car feed the cat | today tomorrow'),
  ],
  [
    'a paragraph between them',
    'one two three\n\nfour five six\n',
    'one two three four five six\n',
    'one two three\n\nnew words\n\nfour five six\n',
    'one two three\n\nnew words\n\nfour five six\n',
  ],
  [
    'the line broken at another place',
    'red green blue pink gold grey\n',
    'red green\nblue pink gold grey\n',
    'red green blue pink\ngold new grey\n',
    'red green\nblue pink\ngold new grey\n',
  ],
  [
    'the lines joined by both, and a word cut out by one',
    '# red green\n# blue pink gold\n',
    '# red green blue pink gold\n',
    '# red green pink gold\n',
    '# red green pink gold\n',
  ],
  ['code marks for words', '```\n```\nra\n', '```\n```\n```\n```\n', 'eob ra\n', '```\n```\neob\n'],
])(
  'two lines one side made one, or one it broke, hold what the other changed there: %s',
  (_, base, one, other, both) => {
    expect(mergedOn(base, one, other)).toBe(both)
  },
)
test.each([
  ['numbers', '2. feed the cat\n', '1. feed the old cat\n', '3. feed the cat now\n', '. feed the old cat now\n'],
  ['bullets', '- feed the cat\n', '* feed the cat\n', '+ feed the cat\n', ' feed the cat\n'],
  ['kinds of block', 'feed the cat\n', '# feed the cat\n', '- feed the cat\n', ' feed the cat\n'],
  ['boxes', '- feed the cat\n', '- [ ] feed the cat\n', '- [x] feed the cat\n', '] feed the cat\n'],
  ['marks within an indent', '2. feed the cat\n', '   1. feed the cat\n', '3. feed the cat\n', '. feed the cat\n'],
])('a line two sides opened with other %s opens as one of them wrote it', (_, base, one, other, end) => {
  const openings = [one, other].map((text) => text.trimStart().slice(0, text.trimStart().indexOf(' feed')))
  for (const merged of [mergedOn(base, one, other), mergedOn(base, other, one)]) {
    expect(merged.endsWith(end)).toBe(true)
    expect(openings).toContain(merged.trimStart().slice(0, merged.trimStart().indexOf(' feed')))
  }
})
test.each([
  [
    'a number and a box',
    '2. [ ] feed the cat\n',
    '3. [ ] feed the cat\n',
    '2. [x] feed the cat\n',
    '3. [x] feed the cat\n',
  ],
  ['a quote and a number', '2. feed the cat\n', '> 2. feed the cat\n', '3. feed the cat\n', '> 3. feed the cat\n'],
  [
    'a number of a line that went',
    '1. a b\n2. c d\n3. e f\n',
    '1. a b\n3. c d\n3. e f\n',
    '1. a b\n3. e f\n',
    '1. a b\n3. e f\n',
  ],
])('%s, each changed by one side, are each taken once', (_, base, one, other, both) => {
  expect(mergedOn(base, one, other)).toBe(both)
  expect(mergedOn(base, other, one)).toBe(both)
})
test('marks two sides put around words beside each other, or around one word, stay with their words', () => {
  const kinds = ['** **', '[[ ]]', '` `', '( )', '" "'].map((one) => one.split(' ') as [string, string])
  const around = (word: string, [open, close]: [string, string]) => open + word + close
  const wrong = kinds.flatMap((mine) =>
    kinds.flatMap((theirs) => {
      const [one, other] = [around('one', mine), around('two', theirs)]
      const beside = mergedOn('see one two there\n', `see ${one} two there\n`, `see one ${other} there\n`)
      const [first, second] = [around('one', mine), around('one', theirs)]
      const same = mergedOn('see one there\n', `see ${first} there\n`, `see ${second} there\n`)
      const within = `see ${mine === theirs ? first : around(second, mine)} there\n`
      return beside === `see ${one} ${other} there\n` && same === within ? [] : [[beside, same]]
    }),
  )
  expect(wrong).toEqual([])
})
const joined = (before: string, items: readonly string[], between: string, after: string) =>
  before + items.join(between) + after
const tagsIn = (text: string) => (parse(text) as { tags: string[] }).tags
const LISTS: [string, (items: readonly string[]) => string, (text: string) => string[]][] = [
  ['tags: [one, two]', (all) => joined('tags: [', all, ', ', ']\n'), tagsIn],
  ['tags: [one,two]', (all) => joined('tags: [', all, ',', ']\n'), tagsIn],
  ['- one, - two', (all) => joined('tags:\n  - ', all, '\n  - ', '\n'), tagsIn],
  ['["one", "two"]', (all) => joined('["', all, '", "', '"]\n'), (text) => JSON.parse(text) as string[]],
  ['#one #two', (all) => joined('#', all, ' #', '\n'), (text) => text.trim().slice(1).split(' #')],
]
test.each(LISTS)('a list like %s that two sides put items in is read back with every item once', (_, shown, read) => {
  const places = fc.array(fc.nat(4), { minLength: 1, maxLength: 3 })
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 4 }), places, places, (many, mine, theirs) => {
      const base = ['one', 'two', 'three', 'four'].slice(0, many)
      const put = (name: string, at: readonly number[]) =>
        at.reduce((all, place, one) => [...all.slice(0, place), `${name}${one}`, ...all.slice(place)], base)
      const sides = [put('mine', mine), put('theirs', theirs)]
      const [local = '', remote = ''] = sides.map(shown)
      const merged = read(mergedOn(shown(base), local, remote))
      expect([...merged].sort()).toEqual([...new Set(sides.flat())].sort())
      for (const side of sides) expect(merged.filter((item) => side.includes(item))).toEqual(side)
    }),
    { numRuns: 500 },
  )
})
