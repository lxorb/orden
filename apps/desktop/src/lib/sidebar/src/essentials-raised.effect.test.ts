import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const Bookmarks = (await import('./Bookmarks.svelte')).default
const { carry } = await import('../../ui-kit/src/api')
const { essentials, workspace } = await import('../../workspace/src/api')
const file = (path: string, is_dir = false) => {
  const name = path.split('/').pop() ?? path
  return { name, path, is_dir, modified: 0, created: 0, children: [] }
}
const TOP = 80
const TALL = 23
const WIDE = 200
let target: HTMLElement
let drawn: ReturnType<typeof mount>
beforeEach(() => {
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: '/space' }])
  workspace.activeSpaceId = 's'
  workspace.tree = { ...file('/space', true), children: [file('/space/a.md'), file('/space/b.md')] }
  workspace.bookmarks.put('/space', [])
  target = document.body.appendChild(document.createElement('div'))
  drawn = mount(Bookmarks, { target, props: { onsearch: () => undefined } })
})
afterEach(() => {
  workspace.panes.dropped()
  void unmount(drawn)
  target.remove()
})
async function opened() {
  await vi.waitFor(() => {
    flushSync()
    expect(target.querySelector('.tiles.is-floating')).not.toBeNull()
  })
  const grid = target.querySelector<HTMLElement>('.tiles.is-floating')!
  grid.getBoundingClientRect = () => new DOMRect(0, TOP, WIDE, TALL)
  return (type: string, clientY: number, clientX = 20) => {
    window.dispatchEvent(new MouseEvent(type, { clientX, clientY, bubbles: true }))
    flushSync()
    return grid.classList.contains('is-raised')
  }
}
test('the empty Essentials of a file drag lie over the list only once the drag came from above them', async () => {
  carry({ setData: () => undefined } as unknown as DataTransfer, ['/space/a.md'])
  workspace.panes.dragged({ tabId: null })
  const over = await opened()
  expect(over('dragover', TOP + TALL + 40)).toBe(false)
  expect(over('dragover', TOP + 4)).toBe(false)
  expect(over('dragover', TOP - 20)).toBe(true)
  expect(over('dragover', TOP + 4)).toBe(true)
  expect(over('dragover', TOP + TALL + 10)).toBe(false)
})
test('the empty Essentials stay over the list for a tab the list does not take', async () => {
  const tab = workspace.openUnsaved('note', '# Plan')
  tab.note.path = '/space/a.md'
  workspace.panes.dragging = { tabId: tab.id }
  const over = await opened()
  expect(over('pointermove', TOP + 4)).toBe(true)
  expect(over('pointermove', TOP + TALL + 40)).toBe(true)
  expect(over('pointermove', TOP + 4)).toBe(true)
})
test('the empty Essentials are offered to an unsaved tab, and give way once it passes over the list', async () => {
  workspace.panes.dragging = { tabId: workspace.openUnsaved('note', '# Plan').id }
  const over = await opened()
  expect(over('pointermove', TOP + 4)).toBe(true)
  expect(over('pointermove', TOP + TALL + 40, WIDE + 100)).toBe(true)
  expect(over('pointermove', TOP + TALL + 40)).toBe(false)
  expect(over('pointermove', TOP + 4)).toBe(false)
  expect(over('pointermove', TOP - 20)).toBe(true)
})
test('a private page is not offered the empty Essentials', async () => {
  workspace.openWebsite(true)
  workspace.active!.address = 'https://example.com/a'
  workspace.panes.dragging = { tabId: workspace.activeTabId! }
  await essentials()
  await tick()
  flushSync()
  expect(target.querySelector('.tiles')).toBeNull()
})
