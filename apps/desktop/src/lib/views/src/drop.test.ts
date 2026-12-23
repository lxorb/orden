import type { Row } from '@orden/bases'
import { describe, expect, test } from 'vitest'
import { dropInto, inOne } from './drop'

const task = (fields: Record<string, unknown>) =>
  ({
    kind: 'task',
    note: {},
    task: { text: 'Pay rent', status: ' ', done: false, tags: [], priority: 4, ...fields },
  }) as unknown as Row
describe('a task card dropped on a board grouped by one of its fields', () => {
  test('takes the column it lands in', () => {
    expect(dropInto('task.status', 'x', task({}))).toEqual({ task: { done: true } })
    expect(dropInto('task.status', '/', task({}))).toEqual({
      task: { status: '/', completed: null, cancelledOn: null },
    })
    expect(dropInto('task.priority', 1, task({}))).toEqual({ task: { priority: 1 } })
    expect(dropInto('task.due', '2026-11-20', task({}))).toEqual({ task: { due: '2026-11-20' } })
    expect(dropInto('task.tags', 'home', task({ tags: ['work'] }), 'work')).toEqual({ task: { tags: ['home'] } })
    expect(dropInto('task.assignee', 'Ana', task({}))).toEqual({ task: { assignee: 'Ana' } })
  })
  test('keeps the tags it has when it comes from outside the board', () => {
    expect(dropInto('task.tags', 'home', task({ tags: ['work'] }))).toEqual({ task: { tags: ['work', 'home'] } })
  })
  test('changes nothing when it lands in its own column', () => {
    expect(dropInto('task.status', ' ', task({}))).toBeNull()
    expect(dropInto('task.priority', 4, task({}))).toBeNull()
  })
  test('moves a task due today onto the day it is dropped on', () => {
    const today = task({ due: '2026-11-15' })
    expect(dropInto('formula.day', '2026-11-21', today, undefined, '2026-11-15')).toEqual({
      task: { due: '2026-11-21' },
    })
    expect(dropInto('formula.day', '2026-11-21', task({}), undefined, '2026-11-15')).toEqual({
      task: { start: '2026-11-21' },
    })
  })
})
test('a card dragged across a column and a lane at once takes both changes as one', () => {
  const row = task({})
  expect(inOne(dropInto('task.status', 'x', row), dropInto('task.priority', 1, row))).toEqual({
    task: { done: true, priority: 1 },
  })
  expect(inOne({ note: { stage: 'Done' } }, { task: { priority: 2 } })).toEqual({
    note: { stage: 'Done' },
    task: { priority: 2 },
  })
  expect(inOne(null, { task: { priority: 2 } })).toEqual({ task: { priority: 2 } })
  expect(inOne(null, null)).toBeNull()
})
