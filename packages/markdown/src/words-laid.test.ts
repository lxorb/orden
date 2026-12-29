import { expect, test } from 'vitest'
import { readsLongLines } from '../../../scripts/growth'
import type { TextNode } from './canvas'
import { guessedWide, plainLines, wordsLaid } from './words-laid'

test.each([
  ['word '.repeat(4000), 1e9, 1],
  ['word '.repeat(4000), 100, 2000],
  ['长'.repeat(20_000), 1e9, 1],
  ['a'.repeat(24_000), 100, 2000],
])('the cost of laying out words grows with their length, %#', (text, room, lines) => {
  let measured = 0
  const laid = plainLines(text, room, 16, (part, size) => {
    measured += part.length
    return guessedWide(part, size)
  })
  expect(laid).toHaveLength(lines)
  expect(measured).toBeLessThanOrEqual(2 * text.length)
})
test.each([240, 1e9])(
  'and so it does for marks of every kind, in a box %i wide',
  (width) => {
    const node: TextNode = { id: 'w', type: 'text', text: '', x: 0, y: 0, width, height: 40, bare: true }
    readsLongLines((text) => wordsLaid({ ...node, text }))
  },
  60_000,
)
test.each([
  ['See aaaaaaaaaabbbbb end', ['See', 'aaaaaaaaaa', 'bbbbb end']],
  ['- aaaaaaaaaabbbbb end', ['• aaaaaaaa', 'aabbbbb', 'end']],
  ['- see aaaaaaaaaabbbbb', ['• see', 'aaaaaaaa', 'aabbbbb']],
])('a word wider than the room begins on a row of its own: %s', (text, lines) => {
  expect(plainLines(text, 10, 1, (part) => part.length)).toEqual(lines)
})
test('a link is laid out as the words it shows', () => {
  const text = 'See [there](https://a.test/b_(c), [[Note|this]] and ![[Picture.png]]'
  expect(plainLines(text, 1e9, 16, guessedWide)).toEqual(['See there, this and Picture.png'])
})
