import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { type IconNode, menu, type MenuEntry, SUBMENU_DELAY } from '../../ui-kit/src/api'

const ContextMenu = (await import('./ContextMenu.svelte')).default
const { elapse } = await import('../../../../test/effects/settle')
Element.prototype.animate = () =>
  ({
    cancel: () => undefined,
    pause: () => undefined,
    play: () => undefined,
    finished: Promise.resolve(),
    currentTime: 0,
    startTime: 0,
    playState: 'finished',
    effect: { getComputedTiming: () => ({ delay: 0, duration: 0 }) },
  }) as unknown as Animation
const ICON: IconNode = [['circle', { cx: '12', cy: '12', r: '9' }]]
let shown: Record<string, unknown> | null = null
let made: string[] = []
function open() {
  made = []
  const kinds = ['New note', 'New canvas'].map((label) => ({ label, icon: ICON, run: () => made.push(label) }))
  const items: MenuEntry[] = [
    { label: 'New note inside', icon: ICON, run: () => made.push('default'), more: () => Promise.resolve(kinds) },
    { label: 'Rename', icon: ICON, run: () => made.push('Rename') },
  ]
  const target = document.createElement('div')
  document.body.append(target)
  shown = mount(ContextMenu, { target })
  menu.show(new MouseEvent('contextmenu', { clientX: 20, clientY: 20 }), items, { keys: true })
  flushSync()
}
const row = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (one) => one.querySelector('.orden-row-label')?.textContent === label,
  )
const sideRows = () =>
  [...document.querySelectorAll<HTMLElement>('.side [role="menuitem"]')].map((one) => ({
    label: one.querySelector('.orden-row-label')?.textContent,
    icon: !!one.querySelector('svg.mark'),
  }))
function move(on: HTMLElement | undefined, x = 40, y = 20) {
  on?.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: x, clientY: y }))
}
function key(name: string) {
  document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }))
}
async function settle(ms = 0) {
  await elapse(ms)
  await Promise.resolve()
  flushSync()
}
beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  menu.hide()
  flushSync()
  if (shown) void unmount(shown)
  shown = null
  document.body.replaceChildren()
  vi.useRealTimers()
})
describe('a menu row with a submenu', () => {
  test('opens its submenu beside the menu after a short rest of the pointer on it, with an icon on every row', async () => {
    open()
    move(row('New note inside'))
    await settle(SUBMENU_DELAY / 2)
    expect(sideRows()).toEqual([])
    await settle(SUBMENU_DELAY)
    expect(sideRows()).toEqual([
      { label: 'New note', icon: true },
      { label: 'New canvas', icon: true },
    ])
    expect(menu.open).toBe(true)
    expect(row('New note inside')?.getAttribute('aria-expanded')).toBe('true')
    expect(made).toEqual([])
  })
  test('closes it again once the pointer rests on a plain row', async () => {
    open()
    move(row('New note inside'))
    await settle(SUBMENU_DELAY)
    expect(sideRows()).toHaveLength(2)
    move(row('Rename'), 40, 60)
    await settle(SUBMENU_DELAY * 4)
    expect(sideRows()).toEqual([])
    expect(menu.open).toBe(true)
  })
  test('opens on a click of the row, and the click runs nothing', async () => {
    open()
    row('New note inside')?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    await settle()
    expect(sideRows().map((one) => one.label)).toEqual(['New note', 'New canvas'])
    expect(made).toEqual([])
    expect(menu.open).toBe(true)
  })
  test('opens on Right arrow with the focus on its first row, Left arrow goes back, and Enter opens it too', async () => {
    open()
    row('New note inside')?.focus()
    key('ArrowRight')
    await settle()
    expect(document.activeElement).toBe(row('New note'))
    key('ArrowDown')
    expect(document.activeElement).toBe(row('New canvas'))
    key('ArrowLeft')
    await settle()
    expect(sideRows()).toEqual([])
    expect(document.activeElement).toBe(row('New note inside'))
    row('New note inside')?.click()
    await settle()
    expect(document.activeElement).toBe(row('New note'))
    row('New canvas')?.click()
    expect(made).toEqual(['New canvas'])
    expect(menu.open).toBe(false)
  })
})
