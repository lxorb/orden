import { readBase, type Row } from '@orden/bases'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { noteRow } from './fixture'

const added: unknown[] = []
const dropped: unknown[] = []
vi.mock('./add', () => ({
  addNote: (_base: unknown, _at: number, _file: unknown, note: { properties: unknown }) => {
    added.push(note.properties)
    return Promise.resolve(null)
  },
}))
vi.mock('./act', async (actual) => ({
  ...(await actual<object>()),
  writeRow: (_row: Row, change: unknown) => {
    dropped.push(change)
    return Promise.resolve(true)
  },
}))
const { kitFor } = await import('./kit')
const { replacedInBase } = await import('./options')
beforeEach(() => {
  added.length = 0
  dropped.length = 0
})
const base = readBase(
  'properties:\n  note.priority:\n    orden:\n      options: [1, 2, 3]\nviews:\n  - type: kanban\n    name: B\n    groupBy:\n      property: note.priority\n',
)
function kitOf(rows: readonly Row[]) {
  const live = { base, at: 0, view: base.views[0], writtenAt: null, fixed: false, rows }
  return kitFor(live as unknown as Parameters<typeof kitFor>[0], {}, null, false)
}
describe('a board grouped by numeric options', () => {
  test('a card dropped in a column writes the number, not the words', () => {
    const row = noteRow('a.md', 'priority: 1')
    kitOf([row]).drop(row, '3', 'note.priority')
    expect(dropped).toEqual([{ note: { priority: 3 } }])
  })
  test('a note added in a column holds the number too', () => {
    kitOf([noteRow('a.md', 'priority: 1')]).add({ property: 'note.priority', key: '3' })
    expect(added).toEqual([{ priority: 3 }])
  })
  test('an option that gets a new name stays a number in the notes that hold one, and is held once in a list', () => {
    const rows = ['priority: 1', "priority: '1'", 'priority: [1, 2, 4]'].map((front, at) => noteRow(`${at}.md`, front))
    const renamed = (to: string) => replacedInBase(base, rows, {} as never, 'note.priority', '1', to)
    expect(renamed('4').map((one) => one.change.note?.priority)).toEqual([4, '4', [4, 2]])
    expect(renamed('low').map((one) => one.change.note?.priority)).toEqual(['low', 'low', ['low', 2, 4]])
  })
  test('words that only look like a number stay words where the notes hold words', () => {
    const row = noteRow('a.md', 'priority: low')
    kitOf([row]).drop(row, '007', 'note.priority')
    expect(dropped).toEqual([{ note: { priority: '007' } }])
  })
})
