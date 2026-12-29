import { cellValue, readBase, type Row } from '@orden/bases'
import { rowsOf } from '@orden/bases/rows'
import { scanRows } from '@orden/bases/scan'
import { scanNote } from '@orden/scan/note'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test } from 'vitest'
import type { RowChange } from '../../rows/src/api'
import Cell from './Cell.svelte'

const TABLE = 'views:\n  - type: table\n'
function rowOf(path: string, text: string): Row {
  const rows = rowsOf({ root: '/space', name: 'Notes' }, { ...scanNote(path, text), ...scanRows(text), stamp: null })
  const found = rows.find((row) => row.kind === 'note')
  if (!found) throw new Error(`no row in ${text}`)
  return found
}
const unmounts: (() => void)[] = []
afterEach(() => {
  for (const done of unmounts.splice(0)) done()
})
function shown(
  row: Row,
  property: string,
  editor: string,
  { editing = true, base = TABLE }: { editing?: boolean; base?: string } = {},
) {
  const target = document.createElement('div')
  document.body.append(target)
  const writes: RowChange[] = []
  const read = readBase(base)
  const context = { today: '2026-11-15', now: '2026-11-15T10:00:00', me: 'Emil' }
  const kit = {
    live: {
      base: read,
      today: '2026-11-15',
      value: (one: Row, name: string) => cellValue(read, name, one, context),
      rows: [row],
    },
    writes: () => true,
    write: (_row: Row, change: RowChange) => void writes.push(change),
    press: () => undefined,
  }
  const cell = mount(Cell, { target, props: { row, property, editor, kit, editing, onstop: () => undefined } as never })
  unmounts.push(() => {
    void unmount(cell)
    target.remove()
  })
  flushSync()
  return { target, writes }
}
function picked(target: HTMLElement, words: string) {
  target.querySelector<HTMLButtonElement>('[role="combobox"]')?.click()
  flushSync()
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (one) => one.textContent.trim() === words,
  )
  if (!option) throw new Error(`no option ${words}`)
  option.click()
  flushSync()
}
test('a checkbox cell on a note without the key shows a box unticked that writes the key when ticked', () => {
  const { target, writes } = shown(rowOf('b.md', 'words\n'), 'note.done', 'checkbox', {
    editing: false,
  })
  const box = target.querySelector<HTMLInputElement>('input[type="checkbox"]')
  expect(box?.checked).toBe(false)
  box?.click()
  flushSync()
  expect(writes).toEqual([{ note: { done: true } }])
})
describe('a number cell, when edited', () => {
  test.each([
    ['1500', '1500'],
    ['3.14159', '3.14159'],
  ])('opens holding %s', (said, expected) => {
    const { target } = shown(rowOf('c.md', `---\nprice: ${said}\n---\n`), 'note.price', 'number')
    expect(target.querySelector('input')?.value).toBe(expected)
  })
})
describe('a select cell, when an option is picked', () => {
  const numbered = `${TABLE}orden:\n  properties:\n    priority:\n      options: [1, 2, 3]\n`
  test('writes a number where the property holds numbers', () => {
    const { target, writes } = shown(rowOf('d.md', '---\npriority: 1\n---\n'), 'note.priority', 'select', {
      base: numbered,
    })
    picked(target, '3')
    expect(writes).toEqual([{ note: { priority: 3 } }])
  })
  test('writes a number where the note has none and every option is a number', () => {
    const { target, writes } = shown(rowOf('d.md', 'words\n'), 'note.priority', 'select', {
      base: numbered,
    })
    picked(target, '2')
    expect(writes).toEqual([{ note: { priority: 2 } }])
  })
  test('keeps words that only look like numbers as words', () => {
    const { target, writes } = shown(rowOf('e.md', "---\nzip: '007'\n---\n"), 'note.zip', 'select', {
      base: `${TABLE}orden:\n  properties:\n    zip:\n      options: ['007', '008']\n`,
    })
    picked(target, '008')
    expect(writes).toEqual([{ note: { zip: '008' } }])
  })
  test('keeps words where the property holds words', () => {
    const { target, writes } = shown(rowOf('f.md', "---\nrank: '1'\n---\n"), 'note.rank', 'select', {
      base: `${TABLE}orden:\n  properties:\n    rank:\n      options: [1, 2]\n`,
    })
    picked(target, '2')
    expect(writes).toEqual([{ note: { rank: '2' } }])
  })
})
