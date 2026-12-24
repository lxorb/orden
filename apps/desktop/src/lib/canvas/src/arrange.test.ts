import { describe, expect, test } from 'vitest'
import { aligned, ALIGNMENTS, distributed, ordered } from './arrange'
import { type Canvas, type CanvasNode } from '@orden/markdown/canvas'
import { merged } from '@orden/markdown/canvas-merge'
import { stamped } from '@orden/markdown/canvas-stamp'

const card = (id: string, x: number, y: number, width = 100, height = 100): CanvasNode => ({
  id,
  type: 'text',
  x,
  y,
  width,
  height,
  text: id,
})
const plane = (nodes: CanvasNode[]): Canvas => ({ nodes, edges: [], ink: [], at: {}, gone: {} })
const at = (canvas: Canvas) => canvas.nodes.map((node) => [node.x, node.y])
const order = (canvas: Canvas) => canvas.nodes.map((node) => node.id).join('')
describe('lining things up', () => {
  const canvas = plane([card('a', 0, 0, 100, 40), card('b', 30, 200, 60, 80), card('c', 900, 900)])
  test.each([
    ['left', [0, 0], [0, 200]],
    ['centre', [0, 0], [20, 200]],
    ['right', [0, 0], [40, 200]],
    ['top', [0, 0], [30, 0]],
    ['middle', [0, 120], [30, 100]],
    ['bottom', [0, 240], [30, 200]],
  ] as const)('by the %s meets the outermost of what is picked, and moves nothing else', (how, a, b) => {
    const lined = aligned(canvas, ['a', 'b'], how)
    expect(at(lined)).toEqual([a, b, [900, 900]])
    expect(lined.nodes[2]).toBe(canvas.nodes[2])
  })
  test.each(ALIGNMENTS)('one thing or none is nothing to line up by the %s', (how) => {
    expect(aligned(canvas, ['a'], how)).toBe(canvas)
    expect(aligned(canvas, [], how)).toBe(canvas)
  })
})
describe('spreading things out', () => {
  test('leaves the outermost where they are and the same gap between each, across or down', () => {
    const across = plane([card('a', 0, 0, 50, 50), card('b', 60, 0, 90, 50), card('c', 300, 0, 50, 50)])
    expect(at(distributed(across, ['a', 'b', 'c'], 'x'))).toEqual([
      [0, 0],
      [130, 0],
      [300, 0],
    ])
    const down = plane([card('a', 0, 0, 50, 50), card('b', 0, 30, 50, 90), card('c', 0, 300, 50, 50)])
    expect(at(distributed(down, ['a', 'b', 'c'], 'y'))).toEqual([
      [0, 0],
      [0, 130],
      [0, 300],
    ])
  })
  test('fewer than three has no middle to move', () => {
    const canvas = plane([card('a', 0, 0), card('b', 300, 0)])
    expect(distributed(canvas, ['a', 'b'], 'x')).toBe(canvas)
  })
})
describe('the z order', () => {
  const canvas = plane([card('a', 0, 0), card('b', 0, 0), card('c', 0, 0), card('d', 0, 0)])
  test.each([
    ['a', 'front', 'bcda'],
    ['d', 'back', 'dabc'],
    ['b', 'forward', 'acbd'],
    ['c', 'backward', 'acbd'],
    ['ab', 'front', 'cdab'],
    ['ab', 'forward', 'cabd'],
    ['d', 'forward', 'abcd'],
    ['a', 'backward', 'abcd'],
  ] as const)('of %s taken to the %s is %s, of the very same cards', (picked, how, wanted) => {
    const after = ordered(canvas, Array.from(picked), how)
    expect(order(after)).toBe(wanted)
    expect(new Set(after.nodes)).toEqual(new Set(canvas.nodes))
    for (const node of after.nodes) expect(canvas.nodes).toContain(node)
  })
  test('survives a merge with a copy that added a card meanwhile', () => {
    const base = stamped(plane([]), canvas, 100)
    const ours = stamped(base, ordered(base, ['a'], 'front'), 200)
    const theirs = stamped(base, { ...base, nodes: [...base.nodes, card('e', 0, 0)] }, 210)
    expect(order(merged(ours, theirs, 1000))).toBe('bcdae')
  })
  test('is no change for a card already in front, for everything, or for nothing', () => {
    for (const how of ['front', 'forward'] as const)
      expect(stamped(canvas, ordered(canvas, ['d'], how), 1)).toBe(canvas)
    expect(ordered(canvas, ['a', 'b', 'c', 'd'], 'front')).toBe(canvas)
    expect(ordered(canvas, [], 'front')).toBe(canvas)
  })
})
test('a frame lined up or spread out carries the cards and the handwriting in it', () => {
  const stroke = (id: string, x: number) => ({
    id,
    tool: 'pen' as const,
    color: '#000000',
    size: 2,
    points: [
      { x, y: 50, pressure: 0.5, tiltX: 0, tiltY: 0, t: 0 },
      { x: x + 20, y: 60, pressure: 0.5, tiltX: 0, tiltY: 0, t: 1 },
    ],
  })
  const canvas: Canvas = {
    ...plane([
      { id: 'f', type: 'group', x: 100, y: 0, width: 300, height: 300 },
      card('in', 120, 40, 40, 40),
      card('far', 0, 500, 40, 40),
      card('end', 1000, 0, 40, 40),
    ]),
    ink: [stroke('s', 200), stroke('out', 700)],
  }
  const inkAt = (from: Canvas) => from.ink.map((one) => one.points[0]?.x)
  const lined = aligned(canvas, ['f', 'far'], 'left')
  expect(at(lined).slice(0, 2)).toEqual([
    [0, 0],
    [20, 40],
  ])
  expect(inkAt(lined)).toEqual([100, 700])
  const spread = distributed(canvas, ['far', 'f', 'end'], 'x')
  expect(at(spread).slice(0, 2)).toEqual([
    [370, 0],
    [390, 40],
  ])
  expect(inkAt(spread)).toEqual([470, 700])
})
