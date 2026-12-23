import type { Row } from '@orden/bases'
import { rowsOf } from '@orden/bases/rows'
import { scanRows } from '@orden/bases/scan'
import { scanNote } from '@orden/scan/note'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const notes = new Map<string, string>()
const removed: string[] = []
const copied: string[] = []
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    spaces: [{ name: 'Space', root: '/space' }],
    undone: { last: null, stack: [] },
    remove: (path: string) => {
      removed.push(path)
      return Promise.resolve()
    },
    duplicate: (path: string) => {
      removed.push(`duplicate ${path}`)
      return Promise.resolve()
    },
  },
  replaceInNotes: (_: unknown, changes: readonly { path: string; make: (now: string) => string | null }[]) => {
    let wrote = 0
    for (const { path, make } of changes) {
      const next = make(notes.get(path) ?? '')
      if (next === null) continue
      notes.set(path, next)
      wrote++
    }
    return Promise.resolve(wrote)
  },
}))
vi.mock('../../ui-controls/src/api', async (actual) => ({
  ...(await actual<object>()),
  copyText: (text: string) => {
    copied.push(text)
    return Promise.resolve()
  },
}))
vi.mock('../../rows/src/api', async () => ({
  rows: {},
  changed: (await import('../../rows/src/write')).changed,
}))
const { cardEntries } = await import('./board-menus')
const PATH = '/space/Daily.md'
const NOTE = '# Daily\n\n- [ ] call bob\n  - [ ] find number\n- [ ] buy milk\n\nNotes stay.\n'
function taskRow(text: string, words: string): Row {
  const read = { ...scanNote('Daily.md', text), ...scanRows(text), stamp: null }
  const found = rowsOf({ root: '/space', name: 'Space' }, read).find((row) => row.task?.text === words)
  if (!found) throw new Error(`no task ${words}`)
  return found
}
async function pick(label: string, row: Row) {
  const entries = cardEntries({
    kit: { choose: () => undefined, open: () => undefined } as never,
    event: {} as MouseEvent,
    row,
    targets: [],
    move: () => undefined,
  })
  const entry = entries.find((one) => (one as { label?: string; run?: () => void } | null)?.label === label) as
    { run?: () => void } | undefined
  if (!entry?.run) throw new Error(`no ${label}`)
  entry.run()
  await new Promise((resolve) => setTimeout(resolve))
}
beforeEach(() => {
  notes.clear()
  notes.set(PATH, NOTE)
  removed.length = 0
  copied.length = 0
})
describe('the menu of a task card', () => {
  test('Delete takes the task and its subtasks out of the note and keeps the note', async () => {
    await pick('Delete', taskRow(NOTE, 'call bob'))
    expect(removed).toEqual([])
    expect(notes.get(PATH)).toBe('# Daily\n\n- [ ] buy milk\n\nNotes stay.\n')
  })
  test('Duplicate copies the task, not the note', async () => {
    await pick('Duplicate', taskRow(NOTE, 'buy milk'))
    expect(removed).toEqual([])
    expect(notes.get(PATH)).toBe(
      '# Daily\n\n- [ ] call bob\n  - [ ] find number\n- [ ] buy milk\n- [ ] buy milk\n\nNotes stay.\n',
    )
  })
  test('Copy link names the task as a block of its note', async () => {
    await pick('Copy link', taskRow(NOTE, 'buy milk'))
    const [link] = copied
    expect(link).toMatch(/^\[\[Daily#\^[\w-]+\]\]$/)
    const id = link?.slice(link.indexOf('^') + 1, -2) ?? ''
    expect(notes.get(PATH)).toContain(`- [ ] buy milk ^${id}\n`)
  })
  test('Duplicate leaves out the task id, so the copy is not a second task of that id', async () => {
    const note = '- [ ] ship 🆔 abc123 📅 2026-11-20\n'
    notes.set(PATH, note)
    await pick('Duplicate', taskRow(note, 'ship'))
    expect(notes.get(PATH)).toBe(`${note}- [ ] ship 📅 2026-11-20\n`)
  })
  test('a task is taken out of the note as it is now, or not at all when it is gone from it', async () => {
    const row = taskRow(NOTE, 'buy milk')
    notes.set(PATH, `New words.\n\n${NOTE}`)
    await pick('Delete', row)
    expect(notes.get(PATH)).toBe(`New words.\n\n${NOTE.replace('- [ ] buy milk\n', '')}`)
    const without = notes.get(PATH)
    await pick('Delete', row)
    expect(notes.get(PATH)).toBe(without)
  })
})
