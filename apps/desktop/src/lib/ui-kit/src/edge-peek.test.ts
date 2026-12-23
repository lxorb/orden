import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { EDGE, EdgePeek, GRACE, type Room } from './edge-peek.svelte'

const WIDTH = 1200
const LIST = 250
let room: Room & { allowed: boolean; busied: boolean; rightToLeft: boolean }
let peek: EdgePeek
let stop: () => void
beforeEach(() => {
  vi.useFakeTimers()
  room = {
    allowed: true,
    busied: false,
    rightToLeft: false,
    may: () => room.allowed,
    width: () => WIDTH,
    over: (x) => x <= LIST,
    busy: () => room.busied,
  }
  peek = new EdgePeek()
  stop = peek.watch(room)
})
afterEach(() => {
  stop()
  vi.useRealTimers()
})
const at = (clientX: number, buttons = 0, pointerType = 'mouse') =>
  peek.moved({ clientX, clientY: 300, buttons, pointerType })
describe('the pointer at the edge', () => {
  test('brings the list out on the move that reaches it, with no wait for it to rest', () => {
    at(400)
    expect(peek.out).toBe(false)
    at(0)
    expect(peek.out).toBe(true)
  })
  test('so a pointer passing it on its way brings it out as well, and goes on past it', () => {
    at(0)
    at(600)
    expect(peek.out).toBe(true)
    vi.advanceTimersByTime(GRACE)
    expect(peek.out).toBe(false)
  })
  test('a pixel or two in from the edge is still at it', () => {
    at(EDGE)
    expect(peek.out).toBe(true)
  })
  test.each([
    ['with a button held: a selection, a row or a tab being carried', () => at(0, 1)],
    ['with a finger, whose drawer has an edge of its own', () => at(0, 0, 'touch')],
    [
      'where it may not: open already, a drawer, full screen, a menu up',
      () => {
        room.allowed = false
        at(0)
      },
    ],
  ])('nor %s', (_, reach) => {
    reach()
    vi.advanceTimersByTime(GRACE * 2)
    expect(peek.out).toBe(false)
  })
})
describe('measuring where the list starts (#2279)', () => {
  const measured = () => {
    const top = vi.fn(() => 0)
    room.top = top
    return top
  }
  test('waits for a pointer at the edge: a move anywhere else lays nothing out', () => {
    const top = measured()
    for (const x of [400, 600, EDGE + 1, 900]) at(x)
    expect(top).not.toHaveBeenCalled()
    at(0)
    expect(top).toHaveBeenCalledTimes(1)
    expect(peek.out).toBe(true)
  })
  test('and for the list to be allowed out, held or touched', () => {
    const top = measured()
    room.allowed = false
    at(0)
    at(0, 1)
    at(0, 0, 'touch')
    expect(top).not.toHaveBeenCalled()
    expect(peek.out).toBe(false)
  })
  test('and out, a move over the list or away from the edge lays nothing out either', () => {
    at(0)
    const top = measured()
    at(100)
    at(600)
    expect(top).not.toHaveBeenCalled()
    room.over = () => false
    at(0)
    expect(top).toHaveBeenCalledTimes(1)
  })
})
describe('the list out over the note', () => {
  beforeEach(() => {
    at(0)
  })
  test('stays while the pointer is over it', () => {
    at(120)
    vi.advanceTimersByTime(GRACE * 4)
    expect(peek.out).toBe(true)
  })
  test('stays while the pointer rests at the edge that brought it out, outside the card', () => {
    at(1)
    at(0)
    at(2)
    vi.advanceTimersByTime(GRACE * 4)
    expect(peek.out).toBe(true)
  })
  test('goes a moment after the pointer leaves it', () => {
    at(600)
    vi.advanceTimersByTime(GRACE - 1)
    expect(peek.out).toBe(true)
    vi.advanceTimersByTime(1)
    expect(peek.out).toBe(false)
  })
  test('and stays for a pointer that slipped past its edge and came back', () => {
    at(600)
    vi.advanceTimersByTime(GRACE / 2)
    at(200)
    vi.advanceTimersByTime(GRACE * 2)
    expect(peek.out).toBe(true)
  })
  test('stays while it is busy, and goes once it is not', () => {
    room.busied = true
    at(600)
    vi.advanceTimersByTime(GRACE * 3)
    expect(peek.out).toBe(true)
    room.busied = false
    vi.advanceTimersByTime(GRACE)
    expect(peek.out).toBe(false)
  })
  test('goes when the pointer leaves the window, and at once when put away', () => {
    peek.away()
    vi.advanceTimersByTime(GRACE)
    expect(peek.out).toBe(false)
    at(0)
    peek.hide()
    expect(peek.out).toBe(false)
  })
  test('and nothing is left listening once the window stops watching', () => {
    stop()
    expect(peek.out).toBe(false)
    at(0)
    expect(peek.out).toBe(false)
    stop = peek.watch(room)
  })
})
