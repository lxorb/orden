import { afterEach, describe, expect, test } from 'vitest'
import { menu } from './menu.svelte'
import { OPENED, overlays } from './overlays'

const rows = [{ label: 'Rename', run: () => undefined }]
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
