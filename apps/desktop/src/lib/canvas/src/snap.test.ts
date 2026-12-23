import { expect, test } from 'vitest'
import { GRID } from '../../plane/src/api'
import { snapMove, snapPoint, snapResize } from './snap'

const box = (x: number, y: number, width = 100, height = 100) => ({ x, y, width, height })
test('in open space a card, an edge and a corner land on the grid', () => {
  expect(snapMove(box(103, 47), [box(500, 900)])).toEqual({ dx: -3, dy: -7, guides: [] })
  expect(snapMove(box(GRID * 3, GRID * 2), [])).toEqual({ dx: 0, dy: 0, guides: [] })
  expect(snapPoint({ x: 103, y: 47 }, [])).toEqual({ dx: -3, dy: -7, guides: [] })
})
test('a card lines up with the nearer neighbour, by an edge or by its middle, and the guide spans both', () => {
  expect(snapMove(box(104, 400), [box(100, 0), box(105, 0)]).dx).toBe(1)
  expect(snapMove(box(98, 400), [box(100, 0)]).dx).toBe(2)
  expect(snapMove(box(203, 400), [box(100, 0)]).dx).toBe(-3)
  expect(snapMove(box(103, 400), [box(100, 0)]).guides).toContainEqual({ axis: 'x', at: 100, from: 0, to: 500 })
})
test('lining up on one axis leaves the other to the grid', () => {
  const snap = snapMove(box(102, 47), [box(100, 900)])
  expect(snap).toMatchObject({ dx: -2, dy: -7 })
  expect(snap.guides).toHaveLength(1)
})
test('a resize moves only the edges its handle pulls', () => {
  expect(snapResize(box(103, 107, 200, 200), 'e', [])).toMatchObject({ dx: -3, dy: 0 })
  expect(snapResize(box(103, 107, 200, 200), 's', [])).toMatchObject({ dx: 0, dy: -7 })
  expect(snapResize(box(103, 107, 200, 200), 'nw', [])).toMatchObject({ dx: -3, dy: -7 })
  expect(snapResize(box(0, 0, 98, 100), 'e', [box(100, 300)]).dx).toBe(2)
})
test('a corner dragged out lines up with the edge or the middle of a thing', () => {
  expect(snapPoint({ x: 348, y: 400 }, [box(300, 0)]).dx).toBe(2)
  const snap = snapPoint({ x: 296, y: 400 }, [box(300, 0)])
  expect(snap.dx).toBe(4)
  expect(snap.guides).toContainEqual({ axis: 'x', at: 300, from: 0, to: 400 })
})
