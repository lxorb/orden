import { afterEach, describe, expect, test } from 'vitest'

import { drags } from '../../ui-kit/src/api'
import { SidebarWidth } from './sidebar-width.svelte'

function sized<T extends HTMLElement>(element: T, width: number): T {
  element.getBoundingClientRect = () => ({ width }) as DOMRect
  return element
}
function laidOut(panes: number, panel: number) {
  const notes = sized(document.createElement('div'), panes)
  notes.setAttribute('data-panes', '')
  document.body.append(notes)
  const column = document.createElement('div')
  const aside = sized(document.createElement('aside'), panel)
  const edge = document.createElement('div')
  edge.setPointerCapture = () => undefined
  aside.append(edge)
  column.append(aside)
  document.body.append(column)
  return { aside, edge }
}
function dragged(size: SidebarWidth, aside: HTMLElement, edge: HTMLElement, by: number) {
  const grip = drags(
    edge,
    size.edge(() => aside),
  )
  for (const [type, clientX, buttons] of [
    ['pointerdown', 500, 1],
    ['pointermove', 500 + by, 1],
    ['pointerup', 500 + by, 0],
  ] as const)
    edge.dispatchEvent(new PointerEvent(type, { clientX, buttons, pointerId: 1, isPrimary: true, bubbles: true }))
  grip.destroy()
}
afterEach(() => {
  document.body.innerHTML = ''
  localStorage.clear()
})
describe('a sidebar width', () => {
  test('drags far past the old 520 px, up to the point where the notes keep 320 px', () => {
    const { aside, edge } = laidOut(1400, 252)
    const size = new SidebarWidth(() => 'left')
    dragged(size, aside, edge, 700)
    expect(size.pixels).toBe(952)
    dragged(size, aside, edge, 5000)
    expect(size.pixels).toBe(252 + 1400 - 320)
    expect(size.widest).toBe(1332)
  })
  test('on the right it grows leftwards and stops at the same floor', () => {
    const { aside, edge } = laidOut(900, 300)
    const size = new SidebarWidth(() => 'right')
    dragged(size, aside, edge, -5000)
    expect(size.pixels).toBe(300 + 900 - 320)
    dragged(size, aside, edge, 5000)
    expect(size.pixels).toBe(size.narrowest)
  })
  test('the End key takes the widest the window allows and Home the narrowest', () => {
    const { aside } = laidOut(1000, 252)
    const size = new SidebarWidth(() => 'left')
    size.step('End', aside)
    expect(size.pixels).toBe(932)
    size.step('Home', aside)
    expect(size.pixels).toBe(size.narrowest)
  })
  test('a panel inside a view grows into its own room, not the whole window', () => {
    const { aside, edge } = laidOut(2000, 240)
    const room = sized(document.createElement('div'), 500)
    room.setAttribute('data-room', '')
    aside.parentElement?.prepend(room)
    const size = new SidebarWidth(() => 'right', 'orden:chat-members-width')
    dragged(size, aside, edge, -5000)
    expect(size.pixels).toBe(240 + 500 - 320)
  })
  test('stored widths keep working, wide ones included, and junk is dropped', () => {
    for (const [kept, read] of [
      [300, 300],
      [520, 520],
      [1100, 1100],
      [90, null],
      ['wide', null],
    ] as const) {
      localStorage.setItem('orden:sidebar-width', JSON.stringify(kept))
      expect(new SidebarWidth(() => 'left').pixels).toBe(read)
    }
    localStorage.setItem('orden:sidebar-width-right', '700')
    expect(new SidebarWidth(() => 'right').pixels).toBe(700)
  })
  test('two docked sidebars share a narrow window by their widths, and one alone takes all of it', () => {
    localStorage.setItem('orden:sidebar-width', '300')
    localStorage.setItem('orden:sidebar-width-right', '900')
    const left = new SidebarWidth(() => 'left')
    const right = new SidebarWidth(() => 'right')
    const leaving = left.dock(true)
    const going = right.dock(true)
    expect(left.share).toBe(0.25)
    expect(right.share).toBe(0.75)
    going()
    expect(left.share).toBe(1)
    expect(right.share).toBe(1)
    leaving()
  })
})
