import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'

vi.mock('../../collab/src/api', () => ({ rooms: { present: {}, seen: {}, following: null } }))
const { workspace } = await import('../../workspace/src/api')
const Tabs = (await import('./Tabs.svelte')).default
Object.defineProperty(HTMLElement.prototype, 'inert', {
  configurable: true,
  get(this: HTMLElement) {
    return this.hasAttribute('inert')
  },
  set(this: HTMLElement, on: boolean) {
    this.toggleAttribute('inert', on)
  },
})
let shown: ReturnType<typeof mount> | undefined
let host: HTMLElement | undefined
afterEach(() => {
  if (shown) void unmount(shown)
  shown = undefined
  host?.remove()
})
function strip(): string[] {
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: '/space' }])
  workspace.activeSpaceId = 's'
  for (let at = 0; at < 3; at++) workspace.openBlank(`Note ${at}`, '# note')
  const paneId = workspace.tabs[0]?.paneId ?? ''
  for (const tab of workspace.tabs) tab.paneId = paneId
  host = document.createElement('div')
  document.body.append(host)
  shown = mount(Tabs, { target: host, props: { paneId } })
  flushSync()
  return workspace.tabsIn(paneId).map((one) => one.id)
}
const pickOf = (id: string) => host?.querySelector<HTMLButtonElement>(`.pick[data-tab="${id}"]`) ?? null
test('a press of the mouse on a tab leaves the keyboard where it was', () => {
  const ids = strip()
  const pick = pickOf(ids[0] ?? '')
  const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
  pick?.dispatchEvent(press)
  expect(press.defaultPrevented).toBe(true)
})
test('the keyboard still reaches a tab', () => {
  const ids = strip()
  const pick = pickOf(ids[1] ?? '')
  pick?.focus()
  expect(document.activeElement).toBe(pick)
})
test('a tab closed while it is dragged ends the drag, and nothing stays marked as its landing', async () => {
  const [first = '', second = ''] = strip()
  const space = document.createElement('div')
  space.dataset.spaceDrop = 'other'
  host?.append(space)
  workspace.changeSpaces((all) => [...all, { id: 'other', name: 'Other', root: '/other' }])
  document.elementFromPoint = () => space
  document.elementsFromPoint = () => [space]
  const point = (type: string, on: EventTarget | null, clientX: number, clientY: number) =>
    on?.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, buttons: 1, clientX, clientY }))
  point('pointerdown', pickOf(first), 10, 10)
  await vi.waitFor(() => {
    point('pointermove', pickOf(first), 40, 400)
    flushSync()
    expect(workspace.panes.dragging).toEqual({ tabId: first })
  })
  expect(space.classList.contains('is-drop')).toBe(true)
  workspace.close(first)
  flushSync()
  await Promise.resolve()
  expect(workspace.panes.dragging).toBe(null)
  expect(space.classList.contains('is-drop')).toBe(false)
  point('pointerup', window, 40, 400)
  point('pointerdown', pickOf(second), 10, 10)
  point('pointermove', pickOf(second), 40, 400)
  flushSync()
  expect(workspace.panes.dragging).toEqual({ tabId: second })
  if (shown) await unmount(shown)
  shown = undefined
  expect(workspace.panes.dragging).toBe(null)
  expect(space.classList.contains('is-drop')).toBe(false)
})
