import { describe, expect, test } from 'vitest'
import { noteRowsOf } from '../src/store'

const SPACE = { root: '/s', name: 'S' }
describe('the rows of a note', () => {
  test('are the note and each of its tasks, anchored to their lines', () => {
    const found = noteRowsOf(SPACE, 'Plan.md', '# Plan\n\n- [ ] call Ada\n- [x] book the room\n')
    expect(found.map((one) => [one.kind, one.root, one.file.space, one.path])).toEqual([
      ['note', '/s', 'S', 'Plan.md'],
      ['task', '/s', 'S', 'Plan.md'],
      ['task', '/s', 'S', 'Plan.md'],
    ])
    expect(found.filter((one) => one.kind === 'task').map((one) => one.anchor?.line)).toEqual([2, 3])
  })
  test('are only the note when it holds no task', () => {
    expect(noteRowsOf(SPACE, 'Notes/Idea.md', 'words').map((one) => one.kind)).toEqual(['note'])
  })
})
