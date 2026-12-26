import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { listing } from '../test/listing'
import { settle } from '../../../../test/effects/settle'

const BOX = '/home/me/Box'
const disk: string[] = []
vi.mock('../../platform/src/tauri', () => ({
  invoke: (command: string, args: { path: string; paths: string[] }) => {
    if (command === 'explorer_list') return Promise.resolve(listing(args.path, args.path === BOX ? disk : []))
    if (command === 'explorer_facts') return Promise.reject(new Error('no facts here'))
    if (command === 'explorer_peek') return Promise.resolve(new ArrayBuffer(1))
    if (command !== 'explorer_trash') return Promise.resolve([])
    for (const path of args.paths) disk.splice(disk.indexOf(path.slice(BOX.length + 1)), 1)
    return Promise.resolve(args.paths.map((path) => ({ path, back: path, at: 1 })))
  },
}))
const { workspace } = await import('../../workspace/src/api')
const { asks, prompt } = await import('../../ui-kit/src/api')
const ExplorerTab = (await import('./ExplorerTab.svelte')).default
const { viewOf } = await import('./view.svelte')
let target: HTMLElement
let close: (() => void) | undefined
beforeEach(() => {
  disk.splice(0, disk.length, 'alpha.txt', 'beta.txt', 'gamma.txt')
  target = document.createElement('div')
  document.body.append(target)
})
afterEach(() => {
  close?.()
  close = undefined
  target.remove()
})
async function explorer() {
  const tab = workspace.openUnsaved('explorer', JSON.stringify({ folder: BOX, back: [], ahead: [] }), 'Box')
  const made = mount(ExplorerTab, { target, props: { tab, focused: true } })
  close = () => void unmount(made)
  await settle()
  return viewOf(tab)
}
function key(key: string, more: KeyboardEventInit = {}) {
  ;(document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }),
  )
  flushSync()
}
const focusedName = () =>
  document.activeElement?.closest('.rows')
    ? (document.activeElement.querySelector('.orden-row-label')?.textContent ?? '')
    : null
test('it comes in front of a field in use without its keyboard, and takes it once chosen', async () => {
  const field = target.appendChild(document.createElement('input'))
  field.focus()
  await explorer()
  expect(document.activeElement).toBe(field)
  close?.()
  asks()
  await explorer()
  expect(focusedName()).toBe('alpha.txt')
})
test('a row put in the trash leaves the keyboard on the next row, so Ctrl+Z right after undoes it', async () => {
  const undo = vi.spyOn(workspace, 'undoFileAction').mockResolvedValue(undefined)
  try {
    const view = await explorer()
    key('b')
    await settle()
    expect(focusedName()).toBe('beta.txt')
    key('Delete')
    await settle()
    expect(disk).toEqual(['alpha.txt', 'gamma.txt'])
    expect(focusedName()).toBe('gamma.txt')
    expect([...view.picked.names]).toEqual(['gamma.txt'])
    key('z', { ctrlKey: true })
    expect(undo).toHaveBeenCalledTimes(1)
    key('ArrowUp')
    await settle()
    expect(focusedName()).toBe('alpha.txt')
    ;(document.activeElement as HTMLElement).blur()
    key('z', { ctrlKey: true })
    expect(undo).toHaveBeenCalledTimes(2)
  } finally {
    undo.mockRestore()
  }
})
test('the last row put in the trash leaves the keyboard on the row before, and the last of all on the list', async () => {
  await explorer()
  key('g')
  await settle()
  key('Delete')
  await settle()
  expect(focusedName()).toBe('beta.txt')
  key('a', { ctrlKey: true })
  key('Delete')
  await vi.waitFor(() => expect(prompt.title).toBe('Delete 2 files?'))
  prompt.submit()
  await settle()
  expect(disk).toEqual([])
  expect(document.activeElement?.classList.contains('rows')).toBe(true)
})
