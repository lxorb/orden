import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test } from 'vitest'

const { SidebarToggle } = await import('../../src/lib/titlebar/src/api')
const { workspace } = await import('../../src/lib/workspace/src/api')
let shown: ReturnType<typeof mount>
let toggle: HTMLButtonElement
function standIns() {
  Element.prototype.scrollIntoView = () => undefined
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
}
beforeEach(() => {
  workspace.closePanel()
  shown = mount(SidebarToggle, { target: document.body, props: { unseen: true } })
  flushSync()
  toggle = document.querySelector<HTMLButtonElement>('[data-side-toggle]')!
})
afterEach(() => {
  void unmount(shown)
  document.body.replaceChildren()
  workspace.closePanel()
})
test('is said and not shown, named for a screen reader, and still opens the list', () => {
  expect(toggle.classList.contains('orden-said')).toBe(true)
  expect(toggle.getAttribute('aria-label')).toBe('Show left sidebar')
  expect(toggle.tabIndex).toBe(0)
  toggle.click()
  flushSync()
  expect(workspace.openOn('left')).toBeTruthy()
})
test('is seen while the keyboard is on it, and said again once it leaves', () => {
  toggle.matches = (selector: string) => selector === ':focus-visible'
  toggle.focus()
  flushSync()
  expect(toggle.classList.contains('orden-said')).toBe(false)
  toggle.blur()
  flushSync()
  expect(toggle.classList.contains('orden-said')).toBe(true)
})
test.each([true, false])('a tablet shows one way to the list, upright %s', async (portrait) => {
  standIns()
  const { viewport } = await import('../../src/lib/ui-kit/src/viewport.svelte')
  const { default: Sidebar } = await import('../../src/lib/sidebar/src/Sidebar.svelte')
  const { Titlebar } = await import('../../src/lib/titlebar/src/api')
  workspace.changeSpaces(() => [{ id: 'work', name: 'Work', root: '/spaces/Work' }])
  workspace.activeSpaceId = 'work'
  workspace.tabs = []
  viewport.device = 'tablet'
  viewport.portrait = portrait
  const host = document.createElement('div')
  document.body.append(host)
  const side = mount(Sidebar, { target: host, props: { side: 'left' } })
  const bar = mount(Titlebar, { target: host, props: { onpalette: () => undefined } })
  try {
    flushSync()
    const inBar = host.querySelector<HTMLButtonElement>('header [data-side-toggle="left"]')!
    expect(inBar.classList.contains('orden-said')).toBe(false)
    expect(inBar.getAttribute('aria-label')).toBe('Show left sidebar')
    inBar.click()
    flushSync()
    expect(workspace.openOn('left')).toBeTruthy()
    expect(!!host.querySelector('header [data-side-toggle="left"]')).toBe(portrait)
    await expect.poll(() => host.querySelector('.head [data-side-toggle="left"]')).toBeTruthy()
    const inHead = host.querySelector<HTMLButtonElement>('.head [data-side-toggle="left"]')!
    expect(inHead.classList.contains('orden-said')).toBe(false)
    inHead.click()
    flushSync()
    expect(workspace.openOn('left')).toBeFalsy()
  } finally {
    viewport.device = 'desktop'
    viewport.portrait = false
    void unmount(bar, { outro: false })
    void unmount(side, { outro: false })
  }
})
test('the drawer head on a phone says it and does not show it, and the bar shows a way back', async () => {
  standIns()
  const { viewport } = await import('../../src/lib/ui-kit/src/viewport.svelte')
  const { fullscreen } = await import('../../src/lib/ui-kit/src/api')
  const { default: Sidebar } = await import('../../src/lib/sidebar/src/Sidebar.svelte')
  const { Titlebar } = await import('../../src/lib/titlebar/src/api')
  workspace.changeSpaces(() => [{ id: 'work', name: 'Work', root: '/spaces/Work' }])
  workspace.activeSpaceId = 'work'
  workspace.tabs = []
  viewport.device = 'phone'
  const host = document.createElement('div')
  document.body.append(host)
  const side = mount(Sidebar, { target: host, props: { side: 'left' } })
  const bar = mount(Titlebar, { target: host, props: { onpalette: () => undefined } })
  try {
    workspace.showPanel('tree')
    flushSync()
    const inHead = host.querySelector<HTMLButtonElement>('.head [data-side-toggle="left"]')!
    expect(inHead.classList.contains('orden-said')).toBe(true)
    expect(inHead.getAttribute('aria-label')).toBe('Hide left sidebar')
    expect(host.querySelector('header [data-side-toggle="left"]')).toBeNull()
    inHead.click()
    flushSync()
    expect(workspace.openOn('left')).toBeFalsy()
    const back = host.querySelector<HTMLButtonElement>('header [data-phone-back]')!
    expect(back.classList.contains('orden-said')).toBe(false)
    expect(back.getAttribute('aria-label')).toBe('Back')
    back.click()
    flushSync()
    expect(workspace.openOn('left')).toBe('tree')
    fullscreen.on = true
    workspace.showPanel('tree')
    flushSync()
    expect(host.querySelector('.head [data-side-toggle="left"]')?.classList.contains('orden-said')).toBe(false)
  } finally {
    fullscreen.on = false
    viewport.device = 'desktop'
    void unmount(bar, { outro: false })
    void unmount(side, { outro: false })
  }
})
