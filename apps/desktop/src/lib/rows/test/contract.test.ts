import { expect, test } from 'vitest'
import { noteRowOf } from '../src/store'

test('a note is one row, whatever tasks it holds', () => {
  const found = noteRowOf({ root: '/s', name: 'S' }, 'Plan.md', '---\ndue: soon\n---\n- [ ] call Ada\n')
  expect([found.root, found.file.space, found.path, found.note]).toEqual(['/s', 'S', 'Plan.md', { due: 'soon' }])
})
