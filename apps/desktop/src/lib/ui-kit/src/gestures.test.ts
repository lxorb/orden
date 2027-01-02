import { describe, expect, test, vi } from 'vitest'
import { keepsSwipe, pullOf, turnOf } from './gestures'

vi.stubGlobal('getComputedStyle', (node: { overflowX: string; touchAction: string }) => ({
  overflowX: node.overflowX,
  touchAction: node.touchAction,
}))
function box(overflowX: string, scrollWidth: number, clientWidth = 320, touchAction = 'auto') {
  return {
    overflowX,
    scrollWidth,
    clientWidth,
    touchAction,
    parentElement: null,
    matches: () => false,
  } as unknown as Element
}
function drawing(): Element {
  return box('hidden', 320, 320, 'none')
}
function nest(outermost: Element, ...inside: Element[]): Element {
  let around = outermost
  for (const one of inside) {
    Object.assign(one, { parentElement: around })
    around = one
  }
  return around
}
const host = box('visible', 320)
describe('what owns the gesture under the finger', () => {
  test('a table wider than its box, which is a box that scrolls', () => {
    expect(keepsSwipe(nest(host, box('auto', 900)), host)).toBe(true)
  })
  test('a cell inside one: the walk goes up to find it', () => {
    const cell = nest(host, box('auto', 900), box('visible', 120, 120))
    expect(keepsSwipe(cell, host)).toBe(true)
  })
  test('not the writing surface, which is wider than its box but clips', () => {
    expect(keepsSwipe(nest(host, box('hidden', 900)), host)).toBe(false)
  })
  test('not a box that scrolls but has nothing to scroll to', () => {
    expect(keepsSwipe(nest(host, box('auto', 320)), host)).toBe(false)
  })
  test('a canvas, which has said it takes every touch on it', () => {
    expect(keepsSwipe(nest(host, drawing()), host)).toBe(true)
  })
  test('and the ink layer inside one, wherever the stroke landed', () => {
    expect(keepsSwipe(nest(host, drawing(), box('visible', 320)), host)).toBe(true)
  })
  test("a phone's board, which turns its columns on a sideways swipe", () => {
    const board = Object.assign(box('visible', 320), { matches: (what: string) => what === '[data-turns-pages]' })
    expect(keepsSwipe(nest(host, board, box('visible', 320)), host)).toBe(true)
  })
  test('but not in a drawer’s edge strip, where the drawer goes first, as Google Docs’ does', () => {
    for (const wide of [box('visible', 320), box('auto', 900)]) {
      const board = Object.assign(wide, { matches: (what: string) => what === '[data-turns-pages]' })
      expect(keepsSwipe(nest(host, board, box('visible', 320)), host, true)).toBe(false)
    }
    expect(keepsSwipe(nest(host, box('auto', 900)), host, true)).toBe(true)
  })
  test.each(['[data-covers]', '[data-push-over]', '.orden-scrim', '.orden-layer', '[role=slider]'])(
    'a box over the page or a slider (%s), at the edge too',
    (kind) => {
      const over = Object.assign(box('visible', 320), { matches: (what: string) => what.split(',').includes(kind) })
      expect(keepsSwipe(nest(host, over, box('visible', 320)), host, true)).toBe(true)
      expect(keepsSwipe(nest(over, box('visible', 320)), over, true)).toBe(false)
    },
  )
  test('not the note, which leaves the sideways drag to whoever wants it', () => {
    const note = box('hidden', 320, 320, 'pan-y pinch-zoom')
    expect(keepsSwipe(nest(host, note), host)).toBe(false)
  })
  test('nothing above the element the gesture belongs to is looked at', () => {
    const above = box('auto', 900)
    const stop = box('visible', 320)
    const line = nest(above, stop, box('visible', 320))
    expect(keepsSwipe(line, stop)).toBe(false)
  })
  test('a touch on nothing is not a touch on a scroller', () => {
    expect(keepsSwipe(null, host)).toBe(false)
  })
})
describe('a sideways swipe', () => {
  test('turns forward when the finger goes left and back when it goes right', () => {
    expect(turnOf(-80, 4)).toBe(1)
    expect(turnOf(80, -4)).toBe(-1)
  })
  test('is not taken from a short drag or from a scroll that drifts sideways', () => {
    expect(turnOf(-40, 0)).toBe(0)
    expect(turnOf(-80, 60)).toBe(0)
    expect(turnOf(0, 200)).toBe(0)
  })
})
describe('a pull down on a list', () => {
  test('follows the finger at half its way, stops growing, and lets go only past its mark', () => {
    expect(pullOf(-20)).toEqual({ shown: 0, away: false })
    expect(pullOf(60)).toEqual({ shown: 30, away: false })
    expect(pullOf(112)).toEqual({ shown: 56, away: true })
    expect(pullOf(900)).toEqual({ shown: 96, away: true })
  })
})
