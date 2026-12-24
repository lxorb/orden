import { expect, test } from 'vitest'
import { spaceRelative } from './space-relative'

test.each<[string, string, string, string | null]>([
  ['/notes', '/notes/Plan.md', './assets//take.weba', 'assets/take.weba'],
  ['/notes', '/notes/a/b/Plan.md', '../../assets/take.weba', 'assets/take.weba'],
  ['/notes', '/notes/Work/Plan.md', 'Plan/take.weba', 'Work/Plan/take.weba'],
  ['C:\\notes', 'C:\\notes\\Work\\Plan.md', '../assets/take.weba', 'assets/take.weba'],
  ['/notes', '/notes/Plan.md', '../assets/take.weba', null],
  ['/notes', '/elsewhere/Plan.md', 'assets/take.weba', null],
])('in %j, the note %j names with %j the file %j', (root, note, written, file) => {
  expect(spaceRelative(root, note, written)).toBe(file)
})
