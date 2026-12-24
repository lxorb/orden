import { describe, expect, test } from 'vitest'
import { RightPan, RIGHT_SLOP } from './right-pan'

const at = (
  x: number,
  y: number,
  more: Partial<{ button: number; buttons: number; pointerType: string; timeStamp: number }> = {},
) => ({
  pointerId: 1,
  pointerType: 'mouse',
  button: 2,
  buttons: 2,
  clientX: x,
  clientY: y,
  timeStamp: 0,
  ...more,
})
describe('the right mouse button held', () => {
  test('and moved past a few pixels pans by each move, and opens no menu', () => {
    const right = new RightPan()
    expect(right.down(at(100, 100))).toBe(true)
    expect(right.move(at(101, 101))).toBeNull()
    expect(right.move(at(100 + RIGHT_SLOP + 2, 100))).toEqual({ dx: RIGHT_SLOP + 2, dy: 0 })
    expect(right.move(at(110, 130))).toEqual({ dx: 110 - (100 + RIGHT_SLOP + 2), dy: 30 })
    expect(right.up(at(110, 130, { timeStamp: 50 }))).toBe('panned')
  })
  test('let go where it was pressed is a right-click: the menu', () => {
    const right = new RightPan()
    right.down(at(10, 10))
    right.move(at(12, 11))
    expect(right.up(at(12, 11))).toBe('menu')
  })
  test('owns the menu the engine asks for while held and just after, but not a key asking later', () => {
    const right = new RightPan()
    expect(right.ownsMenu(0)).toBe(false)
    right.down(at(10, 10))
    expect(right.ownsMenu(5)).toBe(true)
    right.up(at(10, 10, { timeStamp: 100 }))
    expect(right.ownsMenu(200)).toBe(true)
    expect(right.ownsMenu(5000)).toBe(false)
  })
  test('the left button, a pen or a finger is none of its business', () => {
    const right = new RightPan()
    expect(right.down(at(0, 0, { button: 0 }))).toBe(false)
    expect(right.down(at(0, 0, { pointerType: 'pen' }))).toBe(false)
    expect(right.down(at(0, 0, { pointerType: 'touch' }))).toBe(false)
    expect(right.move(at(50, 50))).toBeNull()
    expect(right.up(at(50, 50))).toBeNull()
  })
  test('whose release never came, the window having lost focus, pans no more once the mouse moves bare', () => {
    const right = new RightPan()
    right.down(at(100, 100))
    expect(right.move(at(120, 100))).toEqual({ dx: 20, dy: 0 })
    expect(right.move(at(160, 140, { buttons: 0 }))).toBeNull()
    expect(right.holds(at(170, 150, { buttons: 0 }))).toBe(false)
    expect(right.move(at(200, 200, { buttons: 0 }))).toBeNull()
    expect(right.ownsMenu(10_000)).toBe(false)
  })
  test('whose release never came is over when the mouse presses again, and that press is not its release', () => {
    const right = new RightPan()
    right.down(at(100, 100))
    right.move(at(130, 100))
    expect(right.down(at(140, 100, { button: 0, buttons: 1 }))).toBe(false)
    expect(right.move(at(180, 100, { button: 0, buttons: 1 }))).toBeNull()
    expect(right.up(at(180, 100, { button: 0, buttons: 0 }))).toBeNull()
  })
  test('a release of another button opens no menu, and ends a press whose own release was lost', () => {
    const right = new RightPan()
    right.down(at(10, 10))
    expect(right.up(at(10, 10, { button: 0, buttons: 2 }))).toBeNull()
    expect(right.holds(at(10, 10))).toBe(false)
  })
  test('a finger the system cancels elsewhere leaves the pan going; its own cancel ends it', () => {
    const right = new RightPan()
    right.down(at(100, 100))
    right.move(at(130, 100))
    right.cancel({ pointerId: 9, timeStamp: 0 })
    expect(right.move(at(160, 100))).toEqual({ dx: 30, dy: 0 })
    right.cancel({ pointerId: 1, timeStamp: 0 })
    expect(right.holds(at(170, 100))).toBe(false)
  })
})
