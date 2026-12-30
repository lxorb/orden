import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

Element.prototype.scrollIntoView = () => undefined
const { registerSurfaces: registerTabSurfaces } = await import('../../surfaces/src/api')
const { workspace } = await import('../../workspace/src/api')
const { viewport } = await import('../../ui-kit/src/api')
const { PaneTree, surfacesWarm } = await import('./api')
const { warmSurfaces } = await surfacesWarm()
const { settle } = await import('../../../../test/effects/settle')
const Counted = (await import('../test/Counted.svelte')).default
const UNLOADED = 'Failed to fetch dynamically imported module'
function slow(failing = 0) {
  const waiting: (() => void)[] = []
  const one = {
    asked: 0,
    load: (): Promise<{ default: typeof Counted }> => {
      one.asked += 1
      if (one.asked <= failing) return Promise.reject(new Error(UNLOADED))
      return new Promise((go) => waiting.push(() => go({ default: Counted })))
    },
    arrive: () => {
      for (const go of waiting.splice(0)) go()
    },
  }
  return one
}
const ready = () => Promise.resolve({ default: Counted })
const done: (() => void)[] = []
let target: HTMLElement
beforeEach(() => {
  viewport.device = 'desktop'
  workspace.panes.collapse()
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: '/space' }])
  workspace.activeSpaceId = 's'
  target = document.createElement('div')
  document.body.append(target)
})
afterEach(() => {
  for (const stop of done.splice(0).reverse()) stop()
  target.remove()
  workspace.tabs = []
})
function shown() {
  const tree = mount(PaneTree, { target, props: { frame: workspace.panes.frame } })
  done.push(() => void unmount(tree, { outro: false }))
}
const opened = (kind: 'terminal' | 'pass' | 'time', front = true): string =>
  workspace.openUnsaved(kind, JSON.stringify({ shell: 'bash', folder: null }), kind, null, front).id
const drawn = (id: string) => [...target.querySelectorAll('.counted')].some((one) => one.textContent === id)
test('a kind opened after warming began is warmed once for all its tabs, and no other kind is', async () => {
  const terminal = slow()
  const canvas = slow()
  done.push(registerTabSurfaces({ terminal: terminal.load, canvas: canvas.load }))
  done.push(warmSurfaces())
  shown()
  flushSync()
  await settle()
  expect(terminal.asked).toBe(0)
  for (let one = 0; one < 50; one++) opened('terminal', false)
  const shell = opened('terminal')
  flushSync()
  await settle()
  terminal.arrive()
  await vi.waitFor(() => {
    flushSync()
    expect(drawn(shell)).toBe(true)
  })
  expect([terminal.asked, canvas.asked]).toEqual([1, 0])
})
test('a surface nobody warmed is still drawn once its code arrives', async () => {
  const time = slow()
  done.push(registerTabSurfaces({ time: time.load }))
  const tab = opened('time')
  shown()
  await settle()
  expect(drawn(tab)).toBe(false)
  time.arrive()
  await vi.waitFor(() => {
    flushSync()
    expect(drawn(tab)).toBe(true)
  })
})
test('a warming that could not fetch the code leaves no pane empty: opening the tab fetches it again', async () => {
  const pass = slow(2)
  done.push(registerTabSurfaces({ terminal: ready, pass: pass.load }))
  opened('terminal')
  const tab = opened('pass', false)
  shown()
  done.push(warmSurfaces())
  flushSync()
  await vi.waitFor(() => expect(pass.asked).toBe(2), { timeout: 3000 })
  await settle()
  workspace.activate(tab)
  flushSync()
  await vi.waitFor(() => {
    flushSync()
    pass.arrive()
    expect(drawn(tab)).toBe(true)
  })
  expect(pass.asked).toBe(3)
  expect(target.querySelector('.unloaded')).toBeNull()
})
