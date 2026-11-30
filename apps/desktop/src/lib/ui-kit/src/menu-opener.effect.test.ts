import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { menu } from './menu.svelte'
import { OPENED, OPENS_WITHIN, overlays } from './overlays'

const rows = [{ label: 'Rename', icon: [], run: () => undefined }]
function button(): HTMLButtonElement {
  const made = document.body.appendChild(document.createElement('button'))
  made.setAttribute('aria-haspopup', 'menu')
  return made
}
function shownFrom(target: HTMLElement) {
  target.addEventListener('click', (event) => menu.show(event, rows), { once: true })
  target.click()
}
const pressed = (one: Element) => [one.hasAttribute(OPENED), one.getAttribute('aria-expanded')]
afterEach(() => {
  menu.hide()
  document.body.replaceChildren()
})
describe('the button a menu or popover opens from (#2622)', () => {
  test('looks pressed and says it is expanded while what it opened is open, and lets go when it closes', () => {
    const one = button()
    const close = overlays.show(() => undefined, undefined, one)
    expect(pressed(one)).toEqual([true, 'true'])
    close()
    expect(pressed(one)).toEqual([false, null])
  })
  test('keeps a false it said before, so a menu button still says it is collapsed', () => {
    const one = button()
    one.setAttribute('aria-expanded', 'false')
    const close = overlays.show(() => undefined, undefined, one)
    expect(pressed(one)).toEqual([true, 'true'])
    close()
    expect(pressed(one)).toEqual([false, 'false'])
  })
  test('is the button a menu opened from with a click', () => {
    const one = button()
    shownFrom(one)
    expect(menu.opener).toBe(one)
  })
  test('is the opener a caller names when the menu opens from a made up event', () => {
    const one = button()
    menu.show(new MouseEvent('contextmenu', { clientX: 4, clientY: 8 }), rows, { opener: one })
    expect(menu.opener).toBe(one)
    expect(menu.from).toBeNull()
  })
  test('stays the same while a submenu of its menu opens', () => {
    const one = button()
    shownFrom(one)
    menu.show(new MouseEvent('contextmenu'), rows, { sub: true })
    expect(menu.opener).toBe(one)
  })
  test('is nothing for a menu at the pointer', () => {
    menu.show(new MouseEvent('contextmenu', { clientX: 1, clientY: 1 }), rows)
    expect(menu.opener).toBeNull()
  })
})
describe('a second press on the button that opened a popup closes it (lxorb/orden-issues#1907)', () => {
  const down = (event: Event) => overlays.pressed(event)
  const up = (event: MouseEvent) => overlays.clicked(event)
  beforeEach(() => {
    vi.useFakeTimers()
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('click', up, true)
  })
  afterEach(() => {
    vi.useRealTimers()
    while (overlays.escape());
    document.removeEventListener('pointerdown', down, true)
    document.removeEventListener('click', up, true)
  })
  function opener(popup: string | null, after: number | null) {
    const button = document.body.appendChild(document.createElement('button'))
    if (popup) button.setAttribute('aria-haspopup', popup)
    const layer = document.body.appendChild(document.createElement('div'))
    const state = { open: false, opened: 0 }
    const show = () => {
      state.open = true
      state.opened++
      overlays.show(
        () => (state.open = false),
        () => [layer],
      )
    }
    button.addEventListener('click', () => (after === null ? show() : void setTimeout(show, after)))
    return { button, state }
  }
  function press(one: HTMLElement) {
    one.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    one.click()
  }
  test('when it opens at once', () => {
    const { button, state } = opener(null, null)
    press(button)
    expect(state.open).toBe(true)
    press(button)
    expect([state.open, state.opened, button.hasAttribute(OPENED)]).toEqual([false, 1, false])
  })
  test('when it opens only after what it shows has loaded', () => {
    const { button, state } = opener('dialog', 30)
    press(button)
    vi.advanceTimersByTime(60)
    expect([state.open, button.hasAttribute(OPENED)]).toEqual([true, true])
    press(button)
    vi.advanceTimersByTime(60)
    expect([state.open, state.opened, button.hasAttribute(OPENED)]).toEqual([false, 1, false])
  })
  test('a layer that comes later is not owned by a plain button pressed before it', () => {
    const { button, state } = opener(null, 30)
    press(button)
    vi.advanceTimersByTime(60)
    expect([state.open, button.hasAttribute(OPENED)]).toEqual([true, false])
  })
  test('nor by a popup button pressed long before it', () => {
    const { button, state } = opener('dialog', OPENS_WITHIN + 10)
    press(button)
    vi.advanceTimersByTime(OPENS_WITHIN + 20)
    expect([state.open, button.hasAttribute(OPENED)]).toEqual([true, false])
  })
  test('nor once another press came between', () => {
    const { button, state } = opener('dialog', 30)
    press(button)
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    vi.advanceTimersByTime(60)
    expect([state.open, button.hasAttribute(OPENED)]).toEqual([true, false])
  })
})
