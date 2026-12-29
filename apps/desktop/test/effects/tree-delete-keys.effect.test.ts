import { flushSync } from 'svelte'
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { disk, machine } from '../machine'

vi.mock('../../src/lib/platform/src/tauri', () => machine({ isDesktop: false }))
const { workspace } = await import('../../src/lib/workspace/src/api')
const { ALPHA, BETA, focused, GAMMA, listed, rowOf } = await import('../tree-list')
const { modes } = await import('../../src/lib/modes/src/api')
const { asks, frontTakes } = await import('../../src/lib/ui-kit/src/api')
beforeEach(() => listed(ALPHA, BETA, GAMMA))
async function deleteRow(path: string) {
  await workspace.remove(path, false)
  flushSync()
  await vi.waitFor(() => expect(rowOf(path)).toBeNull())
  flushSync()
}
test('a row deleted under the keyboard hands it on to the row that comes up into its place', async () => {
  rowOf(BETA)!.focus()
  expect(focused()).toBe(BETA)
  await deleteRow(BETA)
  await vi.waitFor(() => expect(focused()).toBe(GAMMA))
})
test('the row a menu asked for with Shift+F10 deleted is the same, though the menu took the keyboard', async () => {
  rowOf(BETA)!.focus()
  rowOf(BETA)!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }),
  )
  const inMenu = document.body.appendChild(document.createElement('button'))
  inMenu.focus()
  inMenu.remove()
  await deleteRow(BETA)
  await vi.waitFor(() => expect(focused()).toBe(GAMMA))
})
test('and the note that comes to the front does not take the keyboard from the row', async () => {
  rowOf(BETA)!.focus()
  rowOf(BETA)!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }),
  )
  const caret = document.body.appendChild(document.createElement('div'))
  caret.tabIndex = 0
  caret.focus()
  rowOf(BETA)!.focus()
  caret.focus()
  await deleteRow(BETA)
  await vi.waitFor(() => expect(focused()).toBe(GAMMA))
  frontTakes(caret)
  expect(focused()).toBe(GAMMA)
  caret.remove()
})
const keyed = (key: string) =>
  document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
test.each<[string, () => unknown]>([
  ['pressed', () => rowOf(BETA)!.click()],
  ['opened with Enter', () => keyed('Enter')],
  ['opened with Space', () => keyed(' ')],
])('a row walked to keeps the keyboard, one %s hands it to the pane before its note is read', async (_, opens) => {
  const box = document.body.appendChild(document.createElement('div'))
  onTestFinished(() => box.remove())
  box.dataset.pane = workspace.panes.focusedId
  const caret = box.appendChild(document.createElement('div'))
  caret.tabIndex = 0
  rowOf(ALPHA)!.focus()
  asks()
  keyed('ArrowDown')
  await vi.waitFor(() => expect(focused()).toBe(BETA))
  frontTakes(caret)
  expect(focused()).toBe(BETA)
  const { invoke } = disk
  let read: () => void = () => undefined
  const slow = new Promise<void>((done) => (read = done))
  disk.invoke = (command, args) => slow.then(() => invoke(command, args))
  onTestFinished(() => {
    disk.invoke = invoke
  })
  asks()
  opens()
  expect(document.activeElement).toBe(box)
  keyed('Delete')
  disk.invoke = invoke
  read()
  await vi.waitFor(() => expect(workspace.active?.path).toBe(BETA))
  expect(rowOf(BETA)).not.toBeNull()
  frontTakes(caret)
  expect(document.activeElement).toBe(caret)
})
test.each([
  ['the row reached with the arrows, not the one picked before', [ALPHA], [ALPHA, GAMMA]],
  ['all that is picked from a row that is part of it', [ALPHA, BETA], [GAMMA]],
])('Delete takes %s', async (_, picks, left) => {
  modes.set('confirmDelete', false)
  onTestFinished(() => modes.set('confirmDelete', true))
  for (const path of picks) workspace.picked.toggle(path)
  rowOf(ALPHA)!.focus()
  keyed('ArrowDown')
  await vi.waitFor(() => expect(focused()).toBe(BETA))
  keyed('Delete')
  await vi.waitFor(() => expect(rowOf(BETA)).toBeNull())
  expect([ALPHA, BETA, GAMMA].filter((path) => disk.files.has(path))).toEqual(left)
})
test('a menu long closed, and something done since, leaves the keyboard where it went', async () => {
  rowOf(BETA)!.focus()
  rowOf(BETA)!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }),
  )
  const elsewhere = document.body.appendChild(document.createElement('input'))
  elsewhere.focus()
  elsewhere.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
  await deleteRow(BETA)
  flushSync()
  expect(document.activeElement).toBe(elsewhere)
  elsewhere.remove()
})
test('the only row left, gone, hands it to the list itself rather than to the page', async () => {
  await deleteRow(ALPHA)
  await deleteRow(GAMMA)
  rowOf(BETA)!.focus()
  await deleteRow(BETA)
  await vi.waitFor(() => expect(document.activeElement?.getAttribute('role')).toBe('tree'))
})
test('and the last row hands it back to the row that is last now', async () => {
  rowOf(GAMMA)!.focus()
  await deleteRow(GAMMA)
  await vi.waitFor(() => expect(focused()).toBe(BETA))
})
test('a keyboard that has gone somewhere else since stays where it went', async () => {
  rowOf(BETA)!.focus()
  const elsewhere = document.body.appendChild(document.createElement('input'))
  elsewhere.focus()
  await deleteRow(BETA)
  expect(document.activeElement).toBe(elsewhere)
  elsewhere.remove()
})
