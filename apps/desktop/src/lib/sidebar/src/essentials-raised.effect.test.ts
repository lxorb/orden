import { flushSync, mount, unmount } from 'svelte'
import { expect, test } from 'vitest'

const Bookmarks = (await import('./Bookmarks.svelte')).default
const { carry } = await import('../../ui-kit/src/api')
const { workspace } = await import('../../workspace/src/api')
const file = (path: string, is_dir = false) => {
  const name = path.split('/').pop() ?? path
  return { name, path, is_dir, modified: 0, created: 0, children: [] }
}
const TOP = 80
const TALL = 23
function over(clientY: number) {
  window.dispatchEvent(new MouseEvent('dragover', { clientY, bubbles: true }))
  flushSync()
}
test('the empty Essentials of a drag lie over the list only once the drag came from above them', () => {
  workspace.spaces = [{ id: 's', name: 'Space', root: '/space' }]
  workspace.activeSpaceId = 's'
  workspace.tree = { ...file('/space', true), children: [file('/space/a.md'), file('/space/b.md')] }
  workspace.bookmarks.put('/space', [])
  const target = document.body.appendChild(document.createElement('div'))
  const drawn = mount(Bookmarks, { target, props: { onsearch: () => undefined } })
  carry({ setData: () => undefined } as unknown as DataTransfer, ['/space/a.md'])
  workspace.panes.dragged({ tabId: null })
  flushSync()
  const grid = target.querySelector<HTMLElement>('.tiles.is-floating')
  expect(grid).not.toBeNull()
  if (!grid) return
  grid.getBoundingClientRect = () => new DOMRect(0, TOP, 200, TALL)
  const raised = () => grid.classList.contains('is-raised')
  over(TOP + TALL + 40)
  expect(raised()).toBe(false)
  over(TOP + 4)
  expect(raised()).toBe(false)
  over(TOP - 20)
  expect(raised()).toBe(true)
  over(TOP + 4)
  expect(raised()).toBe(true)
  over(TOP + TALL + 10)
  expect(raised()).toBe(false)
  workspace.panes.dropped()
  void unmount(drawn)
})
