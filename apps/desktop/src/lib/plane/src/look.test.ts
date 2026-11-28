import { expect, test } from 'vitest'
import { type CanvasNode, emptyCanvas } from '@orden/markdown/canvas'
import { lookedAt, seenIn } from './look'

const card = (id: string, x: number, y: number): CanvasNode => ({
  id,
  type: 'text',
  text: id,
  x,
  y,
  width: 100,
  height: 40,
})
const page = (id: string, y: number): CanvasNode => ({
  id,
  type: 'page',
  paper: 'a4',
  pattern: 'blank',
  x: -397,
  y,
  width: 794,
  height: 1123,
})
const board = (...nodes: CanvasNode[]) => ({ ...emptyCanvas(), nodes })

test('a canvas window shows what its camera sees, at the camera zoom, not the whole board', () => {
  const plane = board(card('a', 0, 0), card('far', 5000, 5000))
  const look = { kind: 'camera', camera: { x: 100, y: 50, scale: 2 }, width: 200, height: 100 } as const
  expect(lookedAt(plane, look)).toEqual({ x: 50, y: 25, width: 100, height: 50 })
})
test('a canvas never looked at is framed whole, but never drawn larger than it is', () => {
  const small = board(card('a', 0, 0))
  expect(lookedAt(small, { kind: 'camera', camera: null, width: 400, height: 200 })).toEqual({
    x: -150,
    y: -80,
    width: 400,
    height: 200,
  })
  const wide = board(card('a', 0, 0), card('b', 1900, 0))
  const framed = lookedAt(wide, { kind: 'camera', camera: null, width: 400, height: 200 })
  expect(framed?.width).toBeGreaterThan(2000)
  expect(lookedAt(emptyCanvas(), { kind: 'camera', camera: null, width: 400, height: 200 })).toBeNull()
})
test('a page note window shows the top of its first page at a readable size', () => {
  const pages = board(page('two', 1163), page('one', 0))
  expect(lookedAt(pages, { kind: 'top', width: 300, height: 200 })).toEqual({ x: -397, y: 0, width: 300, height: 200 })
  expect(lookedAt(pages, { kind: 'top', width: 1588, height: 1000 })).toEqual({
    x: -397,
    y: 0,
    width: 794,
    height: 500,
  })
})
test('only what is near the view is drawn', () => {
  const plane = board(card('a', 0, 0), card('far', 5000, 5000))
  const seen = seenIn(plane, { x: 0, y: 0, width: 200, height: 100 })
  expect(seen.nodes.map((one) => one.id)).toEqual(['a'])
  expect(seenIn(board(card('a', 0, 0)), { x: 0, y: 0, width: 200, height: 100 }).nodes).toHaveLength(1)
})
