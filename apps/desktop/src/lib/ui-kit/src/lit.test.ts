import { expect, test } from 'vitest'
import { followed } from './api'

test.each([
  ['nothing changed, two alike', 'a b b', 2, 'a b b', 2],
  ['one came in front', 'a b', 1, 'x a b', 2],
  ['it was removed', 'a b c', 1, 'a c', -1],
  ['it was renamed', 'a b c', 1, 'a x c', -1],
  ['two alike and one went', 'a b b', 1, 'a b', -1],
  ['a second one like it came', 'a b', 1, 'b a b', -1],
])('a row is followed by its name, and to no other: %s', (_what, was, at, now, found) => {
  expect(followed(was.split(' '), at)(now.split(' '))).toBe(found)
})
