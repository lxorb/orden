import { expect, test } from 'vitest'
import { cursorFor, type Look, nibCursor, rubAcross, rubCursor } from './cursor'

const look = (over: Partial<Look> = {}): Look => ({
  tool: 'select',
  busy: false,
  holding: false,
  over: null,
  nib: { size: 3, colour: '#112233' },
  rub: { size: 10, whole: false },
  ...over,
})
function sizeOf(cursor: string): number {
  const found = /width%3D%22(\d+)%22/.exec(cursor)
  return Number(found?.[1] ?? 0)
}
test('a hand on the plane wins over the tool in hand, and a nib over what lies under it', () => {
  expect(cursorFor(look({ tool: 'draw', holding: true }))).toBe('grab')
  expect(cursorFor(look({ tool: 'draw', holding: true, busy: true }))).toBe('grabbing')
  expect(cursorFor(look({ tool: 'draw', over: 'se' }))).toContain('data:image/svg+xml')
  expect(cursorFor(look({ over: 'se' }))).toBe('nwse-resize')
})
test('the dot of a pen cannot be broken out of by a colour a file made up', () => {
  expect(nibCursor(8, '#ff0000')).toContain(encodeURIComponent('#ff0000'))
  expect(nibCursor(8, '#f00" onload="alert(1)')).not.toContain(encodeURIComponent('onload="'))
})
test('the dot is held in its middle, where the nib is, and never larger than a browser draws', () => {
  const cursor = nibCursor(10, '#000')
  const [, x, y] = /(\d+) (\d+), crosshair$/.exec(cursor) ?? []
  expect([Number(x), Number(y)]).toEqual([sizeOf(cursor) / 2, sizeOf(cursor) / 2])
  expect(sizeOf(nibCursor(4000, '#000'))).toBeLessThanOrEqual(128)
  expect(sizeOf(rubCursor({ size: 500, whole: false }))).toBeLessThanOrEqual(128)
})
test('the ring of an eraser is as wide as it reaches, and big enough to see (#1737)', () => {
  expect(rubAcross({ size: 10, whole: false })).toBe(20)
  expect(rubAcross({ size: 2, whole: true })).toBe(12)
  for (const rub of [
    { size: 2, whole: true },
    { size: 30, whole: false },
  ]) {
    expect(sizeOf(rubCursor(rub))).toBe(rubAcross(rub) + 4)
  }
})
