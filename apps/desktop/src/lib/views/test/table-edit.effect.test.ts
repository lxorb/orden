import { SpaceRoles } from '../../../../test/roles'
import { rowsOf } from '@orden/bases/rows'
import { scanRows } from '@orden/bases/scan'
import { scanNote } from '@orden/scan/note'
import type { Row } from '@orden/bases'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { links } from '../../link-index/src/api'
import { rows } from '../../rows/src/api'
import { workspace } from '../../workspace/src/api'
import { loadViewTab } from '../src/api'
const theirs = new SpaceRoles()

const write = vi.hoisted(() => vi.fn<typeof import('../src/act').writeRow>())
vi.mock('../src/act', () => ({
  writeRow: write,
}))
const FILE = '/space/All.base'
const NOTES = 'views:\n  - type: table\n    order: [file.name, note.price]\n    sort:\n      - property: note.price\n'
const TASKS = 'views:\n  - type: table\n    order: [task.text]\n    orden:\n      rows: tasks\n'
let target: HTMLElement
let held: readonly Row[] = []
let hear: (() => void)[] = []
let saved: Parameters<typeof links.hearSaves>[0][] = []
let made: ReturnType<typeof mount> | null = null
beforeEach(() => {
  workspace.changeSpaces(() => [{ id: 'space', name: 'Notes', root: '/space' }])
  workspace.activeSpaceId = 'space'
  theirs.clear()
  hear = []
  saved = []
  write.mockReset().mockResolvedValue(true)
  vi.spyOn(rows, 'shown').mockImplementation(() => held)
  vi.spyOn(rows, 'settled').mockImplementation((told) => {
    hear.push(told)
    return () => undefined
  })
  vi.spyOn(links, 'hearSaves').mockImplementation((told) => {
    saved.push(told)
    return () => undefined
  })
  target = document.createElement('div')
  document.body.append(target)
})
afterEach(() => {
  if (made) void unmount(made)
  made = null
  target.remove()
})
const reads = (base: string) => vi.spyOn(workspace, 'documentAt').mockReturnValue({ text: base } as never)
async function shown(base: string, first: readonly Row[]) {
  held = first
  reads(base)
  const ViewTab = (await loadViewTab()).default
  made = mount(ViewTab, { target, props: { tab: { path: FILE, doc: '', shown: 'All' } as never, focused: true } })
  await settle()
}
function rowsAre(next: readonly Row[]) {
  held = next
  for (const told of hear) told()
  flushSync()
}
function rowsIn(path: string, text: string, kind: Row['kind']): Row[] {
  const read = { ...scanNote(path, text), ...scanRows(text), stamp: null }
  return rowsOf({ root: '/space', name: 'Notes' }, read).filter((row) => row.kind === kind)
}
const priced = (path: string, price: number) => {
  const [row] = rowsIn(path, `---\nprice: ${price}\n---\n`, 'note')
  if (!row) throw new Error('no row')
  return row
}
const written = () => write.mock.calls.map(([row, change]) => ({ path: row.path, change }))
const cells = () => [...target.querySelectorAll<HTMLElement>('.cell')]
const words = () => cells().map((one) => one.textContent.trim())
const field = () => target.querySelector<HTMLInputElement>('.cell input')
const on = () => target.querySelector('.cell.on')?.textContent.trim() ?? null
function edit(at: number) {
  cells()[at]?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  flushSync()
}
function leave() {
  field()?.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
  flushSync()
}
function press(key: string) {
  const cell = target.querySelector<HTMLElement>('.cell.on') ?? cells()[0]
  cell?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  flushSync()
}
test('a cell being edited stays with its row and its words while the rows are sorted anew', async () => {
  await shown(NOTES, [priced('a.md', 1), priced('b.md', 2)])
  edit(1)
  const box = field()
  if (!box) throw new Error('no field')
  box.value = '7'
  rowsAre([priced('a.md', 1), priced('b.md', 0)])
  expect(field()).toBe(box)
  expect(box.value).toBe('7')
  box.dispatchEvent(new Event('change', { bubbles: true }))
  expect(written()).toEqual([{ path: 'a.md', change: { note: { price: 7 } } }])
  leave()
  expect(words()).toEqual(['b.md', '0', 'a.md', '1'])
  expect(on()).toBe('1')
})
test.each([
  ['Enter', [{ path: 'a.md', change: { note: { price: 7 } } }]],
  ['Escape', []],
])('%s ends the editing of a cell and gives the focus back to it', async (key, writes) => {
  await shown(NOTES, [priced('a.md', 1), priced('b.md', 2)])
  edit(1)
  const box = field()
  if (!box) throw new Error('no field')
  box.value = '7'
  box.addEventListener('blur', () => box.value !== '1' && box.dispatchEvent(new Event('change', { bubbles: true })))
  box.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  await settle()
  expect(field()).toBeNull()
  expect(written()).toEqual(writes)
  expect(document.activeElement).toBe(target.querySelector('.cell.on'))
})
test('a cell being edited keeps its words when its row leaves the table, and then nothing is chosen', async () => {
  await shown(NOTES, [priced('a.md', 1), priced('b.md', 2)])
  edit(1)
  const box = field()
  if (!box) throw new Error('no field')
  box.value = '7'
  rowsAre([priced('b.md', 2)])
  expect(field()).toBe(box)
  box.dispatchEvent(new Event('change', { bubbles: true }))
  expect(written().map((one) => one.path)).toEqual(['a.md'])
  leave()
  expect(words()).toEqual(['b.md', '2'])
  expect(on()).toBeNull()
})
test('an edit taken away from under the person gives the rows back, in a browser that says nothing of the focus', async () => {
  await shown(NOTES, [priced('a.md', 1), priced('b.md', 2)])
  edit(1)
  target.addEventListener('focusout', (event) => event.stopImmediatePropagation(), true)
  reads('views:\n  - type: table\n    order: [file.name]\n')
  for (const told of saved) told(FILE, '', 'here')
  await settle()
  rowsAre([priced('b.md', 2)])
  expect(words()).toEqual(['b.md'])
})
test('a cell that may not be written holds neither the rows nor the arrow keys', async () => {
  theirs.add('/space')
  await shown(NOTES, [priced('a.md', 1), priced('b.md', 2)])
  edit(1)
  press('ArrowLeft')
  expect(on()).toBe('a.md')
  edit(1)
  rowsAre([priced('b.md', 2)])
  expect(words()).toEqual(['b.md', '2'])
})
test('the cell chosen is the task, not its line: it follows it, stays through new words, and goes with it', async () => {
  const tasks = (...words: string[]) => rowsIn('a.md', words.map((one) => `- [ ] ${one}\n`).join(''), 'task')
  await shown(TASKS, tasks('milk', 'eggs'))
  edit(0)
  leave()
  expect(on()).toBe('milk')
  rowsAre(tasks('bread', 'milk', 'eggs'))
  expect(on()).toBe('milk')
  press('F2')
  leave()
  rowsAre(tasks('bread', 'oat milk', 'eggs'))
  expect(on()).toBe('oat milk')
  press('F2')
  leave()
  rowsAre(tasks('bread', 'eggs'))
  expect(on()).toBeNull()
})
test.each([
  ['cards', '.card .title'],
  ['timeline', '.name'],
  ['timeline', '.span'],
])('of a thousand notes %s draws those near the view and no other (%s)', async (type, one) => {
  const note = (at: number) => rowsIn(`/space/Note ${String(at)}.md`, '---\ndue: 2026-10-05\n---\n', 'note')
  const many = Array.from({ length: 1000 }, (_, at) => note(at)).flat()
  await shown(`views:\n  - type: ${type}\n    order: [note.due]\n    orden:\n      date: note.due\n`, many)
  const drawn = target.querySelectorAll(one).length
  expect(drawn).toBeGreaterThan(5)
  expect(drawn).toBeLessThan(60)
})
