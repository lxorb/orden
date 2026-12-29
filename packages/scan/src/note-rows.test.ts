import { expect, test } from 'vitest'
import { noteRowOf } from './note-rows'

test('a note’s row carries the tags of its front matter beside its inline ones', () => {
  const space = { root: '/s', name: 'S' }
  const row = noteRowOf(space, 'Books/Emma.md', '---\ntags: [book, Reading]\n---\nBody #shelf\n')
  expect(row.file.tags).toEqual(['book', 'reading', 'shelf'])
})
