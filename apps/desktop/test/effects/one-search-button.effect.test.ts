import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

globalThis.ResizeObserver = class {
  observe() {
    // Nothing to measure.
  }
  unobserve() {
    // Nothing to measure.
  }
  disconnect() {
    // Nothing to measure.
  }
}
const { viewport } = await import('../../src/lib/ui-kit/src/api')
const { workspace } = await import('../../src/lib/workspace/src/api')
const { Sidebar } = await import('../../src/lib/sidebar/src/api')
const { Titlebar } = await import('../../src/lib/titlebar/src/api')
const onpalette = vi.fn()
let shown: ReturnType<typeof mount>[]
beforeEach(() => {
  workspace.changeSpaces(() => [{ id: 'work', name: 'Work', root: '/spaces/Work' }])
  workspace.activeSpaceId = 'work'
  workspace.tabs = []
  workspace.closePanel()
  onpalette.mockClear()
})
afterEach(() => {
  for (const one of shown) void unmount(one, { outro: false })
  document.body.replaceChildren()
  viewport.device = 'desktop'
  workspace.closePanel()
})
const within = () =>
  [
    ...document.querySelectorAll<HTMLButtonElement>(
      'button[aria-label="Search notes and commands"]:not(.column.shut *)',
    ),
  ].map((one) => {
    one.click()
    return one.closest('aside') ? 'sidebar' : 'bar'
  })
test.each(['desktop', 'tablet'] as const)(
  'one button opens the palette on a %s: in the sidebar while it is docked, in the bar while it is not',
  async (device) => {
    viewport.device = device
    shown = [
      mount(Sidebar, { target: document.body, props: { onpalette } }),
      mount(Titlebar, { target: document.body, props: { onpalette } }),
    ]
    flushSync()
    expect(within()).toEqual(['bar'])
    expect(onpalette).toHaveBeenCalledTimes(1)
    workspace.showPanel('tree')
    await expect.poll(within).toEqual(['sidebar'])
    onpalette.mockClear()
    within()
    expect(onpalette).toHaveBeenCalledTimes(1)
    workspace.showPanel('search')
    flushSync()
    expect(within()).toEqual([])
  },
)
test('a phone, whose tabs hold Search, and the right side have none', () => {
  viewport.device = 'phone'
  workspace.showPanel('tree')
  shown = [
    mount(Sidebar, { target: document.body, props: { onpalette } }),
    mount(Titlebar, { target: document.body, props: { onpalette } }),
    mount(Sidebar, { target: document.body, props: { side: 'right' } }),
  ]
  flushSync()
  expect(within()).toEqual([])
})
