import { afterEach, describe, expect, test, vi } from 'vitest'
import { BOTTOM_ROOM, bottomRoom, holdBottom } from './bottom-room'

const written = new Map<string, string>()
vi.stubGlobal('document', {
  documentElement: { style: { setProperty: (name: string, value: string) => written.set(name, value) } },
})
afterEach(() => written.clear())
describe('the room bars take at the bottom of the screen', () => {
  test('is the tallest bar held there, and nothing once each has left', () => {
    const pen = holdBottom()
    const other = holdBottom()
    pen.take(56.2)
    other.take(40)
    expect(bottomRoom()).toBe(56.2)
    expect(written.get(BOTTOM_ROOM)).toBe('57px')
    pen.leave()
    expect(written.get(BOTTOM_ROOM)).toBe('40px')
    other.leave()
    expect(written.get(BOTTOM_ROOM)).toBe('0px')
  })
  test('counts a bar that is hidden or moved off the bottom as nothing', () => {
    const pen = holdBottom()
    pen.take(Number.NaN)
    expect(bottomRoom()).toBe(0)
    pen.take(-3)
    expect(bottomRoom()).toBe(0)
    pen.leave()
  })
  test('writes nothing again for a height it already holds, nor for a bar that already left', () => {
    const pen = holdBottom()
    pen.take(48)
    written.clear()
    pen.take(48)
    expect(written.size).toBe(0)
    pen.leave()
    written.clear()
    pen.leave()
    expect(written.size).toBe(0)
  })
})
