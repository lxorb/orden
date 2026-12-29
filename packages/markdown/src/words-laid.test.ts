import { expect, test } from 'vitest'
import { guessedWide, plainLines } from './words-laid'

test.each([
  ['word '.repeat(40_000), 1e9, 1],
  ['word '.repeat(40_000), 100, 20_000],
  ['长'.repeat(200_000), 1e9, 1],
  ['a'.repeat(200_000), 100, 200_000 / 12],
  ['['.repeat(200_000), 1e9, 1],
  ['[a]('.repeat(50_000), 1e9, 1],
])('the cost of laying out words grows with their length, %#', (text, room, lines) => {
  let measured = 0
  const began = performance.now()
  const laid = plainLines(text, room, 16, (part, size) => {
    measured += part.length
    return guessedWide(part, size)
  })
  expect(laid).toHaveLength(Math.ceil(lines))
  expect(measured).toBeLessThanOrEqual(2 * text.length)
  expect(performance.now() - began).toBeLessThan(10_000)
})
test('a link is laid out as the words it shows', () => {
  const text = 'See [there](https://a.test/b_(c), [[Note|this]] and ![[Picture.png]]'
  expect(plainLines(text, 1e9, 16, guessedWide)).toEqual(['See there, this and Picture.png'])
})
