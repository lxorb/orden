import { expect, test } from 'vitest'
import { selectionArea, type SelectionRect } from './shape'

const rect = (left: number, top: number, width: number, height = 28): SelectionRect => ({ left, top, width, height })
const screen = (ratio = 1, top = 0) => ({ left: 0, top, ratio })
test('one row is a box with four square corners', () =>
  expect(selectionArea([rect(120, 100, 90)], screen())).toEqual({
    left: 120,
    top: 100,
    width: 90,
    height: 28,
    path: 'M0 0H90V28H0Z',
  }))
test('rows of any shape, both reading directions and several ranges are one area', () =>
  expect(
    selectionArea([rect(180, 100, 320), rect(60, 128, 440), rect(60, 156, 80), rect(300, 156, 80)], screen()),
  ).toEqual({
    left: 60,
    top: 100,
    width: 440,
    height: 84,
    path: 'M120 0H440V28H120ZM0 28H440V56H0ZM0 56H80V84H0ZM240 56H320V84H240Z',
  }))
test('rows that meet between two pixels still meet, on a pixel of the screen', () => {
  const rows = [rect(0, 0.3, 50, 20.3), rect(0, 20.6, 50, 20.3)]
  expect(selectionArea(rows, screen())?.path).toBe('M0 0H50V21H0ZM0 21H50V41H0Z')
  expect(selectionArea(rows, screen(2))?.path).toBe('M0 0H50V20H0ZM0 20H50V40.5H0Z')
  const low = selectionArea(rows, screen(1.25, 38))
  expect([low?.top, low?.path]).toEqual([0.4, 'M0 0H50.4V20H0ZM0 20H50.4V40.8H0Z'])
})
test.each([[[]], [[rect(60, 100, 0)]], [[rect(60, 100, 20, 0)]], [[rect(60, 100, 20, -3)]]])(
  '%j draws nothing',
  (rects) => expect(selectionArea(rects, screen())).toBeNull(),
)
