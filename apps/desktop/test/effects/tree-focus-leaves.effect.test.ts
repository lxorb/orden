import { flushSync } from 'svelte'
import { beforeEach, expect, test, vi } from 'vitest'
import { machine } from '../machine'

vi.mock('../../src/lib/platform/src/tauri', () => machine({ isDesktop: false }))
const { workspace } = await import('../../src/lib/workspace/src/api')
const { ALPHA, BETA, focused, GAMMA, listed, rowOf } = await import('../tree-list')
const BOX = '/space/Box'
beforeEach(() => listed(ALPHA, BETA, GAMMA, `${BOX}/Inside.md`))
async function keyStillWorks() {
  const from = focused()
  expect(from).not.toBeNull()
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }),
  )
  flushSync()
  await vi.waitFor(() => expect(focused()).not.toBe(from))
  expect(document.activeElement).not.toBe(document.body)
}
test('a focused row moved into a folder leaves the keyboard on a row in the list, and the arrows go on from there', async () => {
  rowOf(BETA)!.focus()
  expect(focused()).toBe(BETA)
  await workspace.move(BETA, BOX)
  flushSync()
  await vi.waitFor(() => expect(rowOf(BETA)).toBeNull())
  flushSync()
  await vi.waitFor(() => expect(focused()).not.toBeNull())
  await keyStillWorks()
})
test('a focused row cut and pasted into a folder leaves the keyboard on a row in the list', async () => {
  rowOf(GAMMA)!.focus()
  await workspace.moveMany([GAMMA], BOX)
  flushSync()
  await vi.waitFor(() => expect(rowOf(GAMMA)).toBeNull())
  flushSync()
  await vi.waitFor(() => expect(focused()).not.toBeNull())
  await keyStillWorks()
})
test('a focused row renamed keeps the keyboard on that row under its new name', async () => {
  rowOf(BETA)!.focus()
  await workspace.rename(BETA, 'Zeta.md')
  flushSync()
  await vi.waitFor(() => expect(rowOf(BETA)).toBeNull())
  flushSync()
  await vi.waitFor(() => expect(focused()).toBe('/space/Zeta.md'))
  await keyStillWorks()
})
test('a focused row deleted from somewhere else hands the keyboard to the row now in its place', async () => {
  rowOf(BETA)!.focus()
  await workspace.removeMany([BETA])
  flushSync()
  await vi.waitFor(() => expect(rowOf(BETA)).toBeNull())
  flushSync()
  await vi.waitFor(() => expect(focused()).toBe(GAMMA))
  await keyStillWorks()
})
