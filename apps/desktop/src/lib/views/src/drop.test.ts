import type { Row } from '@orden/bases'
import { describe, expect, test } from 'vitest'
import { dropInto, inOne } from './drop'

const row = (note: Row['note']) => ({ kind: 'note', note }) as unknown as Row
describe('a card dropped on a board grouped by one of its properties', () => {
  test('takes the column it lands in', () => {
    expect(dropInto('note.stage', 'Done', row({ stage: 'New' }))).toEqual({ note: { stage: 'Done' } })
    expect(dropInto('stage', 'Done', row({}))).toEqual({ note: { stage: 'Done' } })
    expect(dropInto('note.tags', 'home', row({ tags: ['work'] }), 'work')).toEqual({ note: { tags: ['home'] } })
  })
  test('keeps the values it has when it comes from outside the board', () => {
    expect(dropInto('note.tags', 'home', row({ tags: ['work'] }))).toEqual({ note: { tags: ['work', 'home'] } })
  })
  test('changes nothing in its own column, nor in one that is worked out', () => {
    expect(dropInto('note.stage', 'New', row({ stage: 'New' }))).toBeNull()
    expect(dropInto('file.folder', 'Work', row({}))).toBeNull()
    expect(dropInto('formula.late', true, row({}))).toBeNull()
  })
})
test('a card dragged across a column and a lane at once takes both changes as one', () => {
  expect(inOne({ note: { stage: 'Done' } }, { note: { who: 'Ana' } })).toEqual({ note: { stage: 'Done', who: 'Ana' } })
  expect(inOne(null, { note: { who: 'Ana' } })).toEqual({ note: { who: 'Ana' } })
  expect(inOne(null, null)).toBeNull()
})
