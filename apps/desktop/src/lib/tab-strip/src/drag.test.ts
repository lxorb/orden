import { beforeEach, describe, expect, test } from 'vitest'
import { TabDrag, THRESHOLD } from './drag.svelte'

let tabs: string[]
let width: number
beforeEach(() => {
  tabs = ['a', 'b', 'c', 'd']
  width = 100
})
function pressed(id: string, ids = [id]) {
  const drag = new TabDrag(() => ({
    order: tabs.map((one) => ({ id: one })),
    widths: tabs.map(() => width),
    room: 800,
  }))
  const along = tabs.indexOf(id) * width + 30
  drag.down({ pointer: 1, tabId: id, ids, plain: false, along, x: along, y: 20, grab: 30, grabY: 0, finger: false })
  return drag
}
const to = (drag: TabDrag, along: number, inside = true, y = 20) => drag.move(along, along, y, inside)
const shown = (drag: TabDrag) => drag.laid.order.map((one) => one.id)
describe('a press on a tab', () => {
  test('is a click until it has gone ten pixels', () => {
    const drag = pressed('a')
    expect(to(drag, 30 + THRESHOLD)).toBe(false)
    expect(drag.on).toBe(false)
    expect(drag.release()).toEqual({ kind: 'click' })
  })
  test('then lifts, and the tab is fixed to the pointer where it was grabbed', () => {
    const drag = pressed('b')
    expect(to(drag, 130 + THRESHOLD + 1)).toBe(true)
    expect(drag.on).toBe(true)
    expect(drag.x).toBe(100 + THRESHOLD + 1)
  })
  test('diagonally too: the distance is the straight line', () => {
    const drag = pressed('a')
    drag.move(30 + 8, 30 + 8, 20 + 8, true)
    expect(drag.on).toBe(true)
  })
})
describe('a tab carried along the strip', () => {
  test("takes the next slot once past the neighbour's middle", () => {
    const drag = pressed('a')
    to(drag, 70)
    expect(drag.slot).toBe(0)
    to(drag, 30 + 51)
    expect(drag.slot).toBe(1)
    to(drag, 30 + 251)
    expect(drag.slot).toBe(3)
    expect(drag.release()).toEqual({ kind: 'moved', tabId: 'a', ids: ['a'], from: 0, to: 3, before: null })
  })
  test('does not flick back on a pixel: the pointer has to come sixteen back first', () => {
    tabs = ['a', 'b', 'c']
    width = 238
    const drag = pressed('a')
    to(drag, 30 + 130)
    expect(drag.slot).toBe(1)
    to(drag, 30 + 118)
    expect(drag.slot).toBe(1)
    to(drag, 30 + 110)
    expect(drag.slot).toBe(0)
  })
  test('stops at the ends of the strip', () => {
    const drag = pressed('b')
    to(drag, -400)
    expect(drag.x).toBe(0)
    to(drag, 5000)
    expect(drag.x).toBe(700)
    expect(drag.slot).toBe(3)
  })
  test('let go where it started, it moved nothing', () => {
    const drag = pressed('c')
    to(drag, 230 + 20)
    to(drag, 230)
    expect(drag.release()).toMatchObject({ kind: 'moved', tabId: 'c', from: 2, to: 2 })
  })
  test('Escape puts it back', () => {
    const drag = pressed('a')
    to(drag, 30 + 251)
    drag.cancel()
    expect(drag.on).toBe(false)
    expect(drag.release()).toEqual({ kind: 'click' })
  })
})
describe('tabs that come and go while one is carried', () => {
  test.each([
    ['closes before it', ['b', 'c', 'd'], ['c', 'b', 'd'], 0],
    ['opens before it', ['new', 'a', 'b', 'c', 'd'], ['new', 'a', 'c', 'b', 'd'], 2],
    ['closes where it was aimed', ['a', 'c', 'd'], ['a', 'c', 'd'], 1],
  ])('one that %s leaves it where it is shown', (_, now, order, slot) => {
    const drag = pressed('c')
    to(drag, 230 - 100)
    expect(shown(drag)).toEqual(['a', 'c', 'b', 'd'])
    tabs = now
    expect(shown(drag)).toEqual(order)
    expect(drag.release()).toMatchObject({ kind: 'moved', tabId: 'c', to: slot })
  })
  test('one of several carried that closes is let go of, and the rest land together', () => {
    const drag = pressed('b', ['a', 'b', 'c'])
    to(drag, 130 + 90)
    tabs = ['a', 'b', 'd']
    expect(drag.release()).toEqual({ kind: 'moved', tabId: 'b', ids: ['a', 'b'], from: 0, to: 1, before: null })
  })
})
describe('a tab carried out of the strip', () => {
  test('is out, and says so when it is let go', () => {
    const drag = pressed('a')
    to(drag, 30 + 20)
    to(drag, 30 + 20, false, 200)
    expect(drag.out).toBe(true)
    expect(drag.pointer).toEqual({ x: 50, y: 200 })
    expect(drag.release()).toEqual({ kind: 'out', tabId: 'a', ids: ['a'] })
  })
  test('and back in takes the slot nearest it straight away', () => {
    const drag = pressed('a')
    to(drag, 30 + 20)
    to(drag, 30 + 20, false, 200)
    to(drag, 30 + 205)
    expect(drag.out).toBe(false)
    expect(drag.slot).toBe(2)
  })
})
