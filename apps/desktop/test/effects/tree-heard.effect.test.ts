import { flushSync, tick } from 'svelte'
import { beforeEach, expect, test, vi } from 'vitest'
import { disk, machine } from '../machine'

vi.mock('../../src/lib/platform/src/tauri', () => machine({ isDesktop: false }))
const { workspace } = await import('../../src/lib/workspace/src/api')
const { ALPHA, BETA, GAMMA, listed, rowOf } = await import('../tree-list')
const ZETA = '/space/Zeta.md'
const picked = () => [...document.querySelectorAll<HTMLElement>('.row.is-picked')].map((row) => row.dataset.path)
const order = () => [...document.querySelectorAll<HTMLElement>('.row[data-path]')].map((row) => row.dataset.path)
async function heardMove(from: string, to: string, read = false) {
  await disk.invoke('rename_note', { from, to })
  if (read) await workspace.loadTree()
  await workspace.fileMoved(from, to, 'file')
  flushSync()
  await tick()
}
beforeEach(() => listed(ALPHA, BETA, GAMMA))
test('a row renamed on another device is the same row, with the keyboard and the pick on it', async () => {
  const row = rowOf(BETA)!
  workspace.picked.select(BETA)
  row.focus()
  flushSync()
  await heardMove(BETA, ZETA)
  expect(order()).toEqual([ALPHA, GAMMA, ZETA])
  expect(rowOf(ZETA)).toBe(row)
  expect(document.activeElement).toBe(row)
  expect(picked()).toEqual([ZETA])
  await workspace.loadTree()
  flushSync()
  await tick()
  expect(rowOf(ZETA)).toBe(row)
  expect(document.activeElement).toBe(row)
  expect(picked()).toEqual([ZETA])
})
test('a row picked but not under the keyboard stays picked when its new name is read before the rename is told (lxorb/orden-issues#2601)', async () => {
  workspace.picked.select(BETA)
  rowOf(ALPHA)!.focus()
  flushSync()
  await heardMove(BETA, ZETA, true)
  expect(picked()).toEqual([ZETA])
  expect(workspace.picked.paths).toEqual([ZETA])
  expect(document.activeElement).toBe(rowOf(ALPHA))
})
test('the note being read, renamed elsewhere, stays picked where it went', async () => {
  rowOf(BETA)!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await vi.waitFor(() => expect(workspace.active?.path).toBe(BETA))
  flushSync()
  expect(picked()).toEqual([BETA])
  await heardMove(BETA, ZETA)
  await workspace.loadTree()
  flushSync()
  expect(workspace.active?.path).toBe(ZETA)
  expect(picked()).toEqual([ZETA])
  expect(rowOf(ZETA)?.classList.contains('is-on')).toBe(true)
})
test('a row another device deleted leaves the list at once, and the keyboard on its own row', async () => {
  const row = rowOf(GAMMA)!
  row.focus()
  flushSync()
  disk.files.delete(ALPHA)
  await workspace.fileGone(ALPHA, 'file')
  workspace.heardGone(ALPHA)
  flushSync()
  await tick()
  expect(order()).toEqual([BETA, GAMMA])
  expect(document.activeElement).toBe(row)
})
