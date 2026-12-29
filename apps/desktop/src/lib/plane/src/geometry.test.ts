import { describe, expect, test } from 'vitest'
import type { Canvas, CanvasNode } from '@orden/markdown/canvas'
import {
  type Box,
  bounds,
  boxOf,
  caught,
  edgeEnds,
  edgeMiddle,
  edgePath,
  facingSide,
  GRID,
  type HandleId,
  handlesOf,
  insideGroup,
  insidePolygon,
  isLineShape,
  keptAspect,
  nodeAt,
  resizedBox,
  shapePath,
  sideBySide,
  within,
} from './geometry'
import { reach } from './edits'

function card(id: string, x: number, y: number, width = 100, height = 100): CanvasNode {
  return { id, type: 'text', x, y, width, height, text: '' }
}
function group(id: string, x: number, y: number, width: number, height: number): CanvasNode {
  return { id, type: 'group', x, y, width, height }
}
describe('which side faces which', () => {
  const here = { x: 0, y: 0, width: 100, height: 100 }
  test('is the way the other box lies', () => {
    expect(facingSide(here, { x: 400, y: 0, width: 100, height: 100 })).toBe('right')
    expect(facingSide(here, { x: -400, y: 0, width: 100, height: 100 })).toBe('left')
    expect(facingSide(here, { x: 0, y: 400, width: 100, height: 100 })).toBe('bottom')
    expect(facingSide(here, { x: 0, y: -400, width: 100, height: 100 })).toBe('top')
  })
  test('reads a wide box as wide', () => {
    const wide = { x: 0, y: 0, width: 600, height: 40 }
    expect(facingSide(wide, { x: 200, y: 200, width: 40, height: 40 })).toBe('bottom')
  })
})
describe('where an edge starts and ends', () => {
  const from = card('a', 0, 0)
  const to = card('b', 400, 0)
  test('follows the sides the file names', () => {
    const ends = edgeEnds(
      { id: 'e', fromNode: 'a', fromSide: 'bottom', toNode: 'b', toSide: 'top' },
      boxOf(from),
      boxOf(to),
    )
    expect(ends.from).toEqual({ x: 50, y: 100 })
    expect(ends.to).toEqual({ x: 450, y: 0 })
  })
  test('works out a side the file leaves out from where the cards are', () => {
    const ends = edgeEnds({ id: 'e', fromNode: 'a', toNode: 'b' }, boxOf(from), boxOf(to))
    expect(ends.fromSide).toBe('right')
    expect(ends.toSide).toBe('left')
    expect(ends.from).toEqual({ x: 100, y: 50 })
    expect(ends.to).toEqual({ x: 400, y: 50 })
  })
  test('is a curve that starts and ends where the sides are', () => {
    const ends = edgeEnds({ id: 'e', fromNode: 'a', toNode: 'b' }, boxOf(from), boxOf(to))
    const path = edgePath(ends)
    expect(path.startsWith('M 100 50 C ')).toBe(true)
    expect(path.endsWith(' 400 50')).toBe(true)
  })
  test('puts a label halfway along it', () => {
    const ends = edgeEnds({ id: 'e', fromNode: 'a', toNode: 'b' }, boxOf(from), boxOf(to))
    const middle = edgeMiddle(ends)
    expect(middle.x).toBeCloseTo(250)
    expect(middle.y).toBeCloseTo(50)
  })
})
describe('what is under a point', () => {
  const nodes = [card('under', 0, 0), card('over', 50, 50)]
  test('is the topmost card that holds it', () => {
    expect(nodeAt(nodes, { x: 60, y: 60 })?.id).toBe('over')
    expect(nodeAt(nodes, { x: 10, y: 10 })?.id).toBe('under')
    expect(nodeAt(nodes, { x: 500, y: 500 })).toBeNull()
  })
  test('counts the edges of a card as the card', () => {
    const box = boxOf(nodes[0]!)
    expect(within(box, { x: 0, y: 0 })).toBe(true)
    expect(within(box, { x: 100, y: 100 })).toBe(true)
    expect(within(box, { x: 101, y: 50 })).toBe(false)
  })
  test('picks a group up by its frame and not by the middle of it', () => {
    const framed = [group('g', 0, 0, 400, 400), card('inside', 100, 100)]
    expect(nodeAt(framed, { x: 2, y: 200 })?.id).toBe('g')
    expect(nodeAt(framed, { x: 300, y: 40 })).toBeNull()
    expect(nodeAt(framed, { x: 150, y: 150 })?.id).toBe('inside')
  })
})
describe('a rubber band', () => {
  test('catches every card it touches at all', () => {
    const nodes = [card('a', 0, 0), card('b', 300, 0), card('c', 90, 90)]
    expect(caught(nodes, { x: -10, y: -10, width: 120, height: 120 })).toEqual(['a', 'c'])
    expect(caught(nodes, { x: 500, y: 500, width: 10, height: 10 })).toEqual([])
  })
})
describe('what a drag carries', () => {
  const dragged = (on: Canvas, picked: string[]) => [...reach(on, picked)]
  const canvas: Canvas = {
    nodes: [group('g', 0, 0, 400, 400), card('in', 50, 50), card('out', 900, 900)],
    edges: [],
    ink: [],
    at: {},
    gone: {},
  }
  test('is the cards themselves when no group is among them', () => {
    expect(dragged(canvas, ['in'])).toEqual(['in'])
  })
  test('is a group and everything inside it', () => {
    expect(dragged(canvas, ['g']).sort()).toEqual(['g', 'in'])
  })
  test('reaches through a group inside a group', () => {
    const nested: Canvas = {
      nodes: [group('outer', 0, 0, 800, 800), group('inner', 100, 100, 300, 300), card('deep', 150, 150)],
      edges: [],
      ink: [],
      at: {},
      gone: {},
    }
    expect(dragged(nested, ['outer']).sort()).toEqual(['deep', 'inner', 'outer'])
  })
  test('leaves what is locked in place where it is (#643)', () => {
    const held = {
      ...canvas,
      nodes: [canvas.nodes[0]!, { ...card('in', 50, 50), locked: true as const }],
    }
    expect(dragged(held, ['g'])).toEqual(['g'])
  })
  test('leaves a card and a stroke that stick out of the group', () => {
    const stroke = (id: string, x: number) => ({
      ...{ id, tool: 'pen' as const, color: 'ink', size: 2 },
      points: [x, x + 40].map((at) => ({ x: at, y: 200, pressure: 0.5, tiltX: 0, tiltY: 0, t: 0 })),
    })
    const across = {
      ...canvas,
      nodes: [...canvas.nodes, card('across', 350, 50)],
      ink: [stroke('inked', 100), stroke('sticks out', 380)],
    }
    expect(dragged(across, ['g']).sort()).toEqual(['g', 'in', 'inked'])
  })
  test('counts a card as inside only when the whole of it is', () => {
    expect(insideGroup({ x: 0, y: 0, width: 100, height: 100 }, { x: 10, y: 10, width: 50, height: 50 })).toBe(true)
    expect(insideGroup({ x: 0, y: 0, width: 100, height: 100 }, { x: 80, y: 10, width: 50, height: 50 })).toBe(false)
  })
})
describe('resizing a box', () => {
  const box = { x: 100, y: 100, width: 240, height: 160 }
  const least = GRID * 2
  const ACROSS = { nw: 'se', n: 's', ne: 'sw', e: 'w', se: 'nw', s: 'n', sw: 'ne', w: 'e' } as const
  const spotOf = (one: Box, handle: HandleId) => handlesOf(one).find(({ id }) => id === handle)!.at
  const PULLS = [-1000, -27.4, 0, 40, 333.3]
  const pulls = PULLS.flatMap((dx) => PULLS.map((dy) => [dx, dy] as const))
  test.each(handlesOf(box).map(({ id }) => id))('by %s moves what it pulls and holds what lies across', (handle) => {
    const [from, held] = [spotOf(box, handle), spotOf(box, ACROSS[handle])]
    const moved = (axis: 'x' | 'y', by: number) => {
      const way = Math.sign(from[axis] - held[axis])
      return held[axis] + way * Math.max(least, way * (Math.round(from[axis] + by) - held[axis]))
    }
    for (const [dx, dy] of pulls) {
      const now = resizedBox(box, handle, dx, dy, least)
      expect(spotOf(now, ACROSS[handle])).toEqual(held)
      expect(spotOf(now, handle)).toEqual({
        x: from.x === held.x ? from.x : moved('x', dx),
        y: from.y === held.y ? from.y : moved('y', dy),
      })
      const kept = keptAspect(box, now, handle, least)
      const still = spotOf(kept, ACROSS[handle])
      expect(Math.hypot(still.x - held.x, still.y - held.y)).toBeLessThan(1)
      if (Math.min(kept.width, kept.height) > least) {
        expect(Math.abs(kept.width - (kept.height * box.width) / box.height)).toBeLessThan(1)
      }
    }
  })
  test('leaves a box with no size to keep the shape of alone', () => {
    const now = { x: 0, y: 0, width: 20, height: 20 }
    expect(keptAspect({ x: 0, y: 0, width: 0, height: 0 }, now, 'se', 10)).toBe(now)
  })
})
describe('the corners of a shape', () => {
  const box = { x: 0, y: 0, width: 100, height: 60 }
  const shape = (
    kind: 'rhombus' | 'triangle' | 'line' | 'elbow',
    up = false,
  ): Extract<CanvasNode, { type: 'shape' }> => ({
    id: 's',
    type: 'shape',
    shape: kind,
    ...box,
    ...(up ? { up: true } : {}),
  })
  test('is four points for a diamond, on the middles of its sides', () => {
    expect(shapePath(shape('rhombus'))).toEqual([
      { x: 50, y: 0 },
      { x: 100, y: 30 },
      { x: 50, y: 60 },
      { x: 0, y: 30 },
    ])
  })
  test('is three points for a triangle, standing on its base', () => {
    expect(shapePath(shape('triangle'))).toEqual([
      { x: 50, y: 0 },
      { x: 100, y: 60 },
      { x: 0, y: 60 },
    ])
  })
  test('is two points for a line, corner to corner, either diagonal', () => {
    expect(shapePath(shape('line'))).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 60 },
    ])
    expect(shapePath(shape('line', true))).toEqual([
      { x: 0, y: 60 },
      { x: 100, y: 0 },
    ])
  })
  test('is three points for an elbow: along, and then down', () => {
    expect(shapePath(shape('elbow'))).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 60 },
    ])
  })
  test('says which shapes are lines and which are bodies', () => {
    expect(isLineShape('line')).toBe(true)
    expect(isLineShape('arrow')).toBe(true)
    expect(isLineShape('elbow')).toBe(true)
    expect(isLineShape('rect')).toBe(false)
    expect(isLineShape('rhombus')).toBe(false)
  })
})
describe('inside a polygon', () => {
  const diamond = [
    { x: 50, y: 0 },
    { x: 100, y: 30 },
    { x: 50, y: 60 },
    { x: 0, y: 30 },
  ]
  test('is the middle of it and not the corners of its box', () => {
    expect(insidePolygon(diamond, { x: 50, y: 30 })).toBe(true)
    expect(insidePolygon(diamond, { x: 2, y: 2 })).toBe(false)
    expect(insidePolygon(diamond, { x: 98, y: 58 })).toBe(false)
  })
})
describe('the box around everything', () => {
  test('is what a fit frames', () => {
    expect(bounds([card('a', 0, 0), card('b', 300, 400, 50, 50)])).toEqual({
      x: 0,
      y: 0,
      width: 350,
      height: 450,
    })
  })
  test('is nothing at all for an empty canvas', () => {
    expect(bounds([])).toBeNull()
  })
})
const across = (x: number, width: number) => ({ x, y: 7, width, height: 20 })
const down = (y: number, height: number) => ({ x: 7, y, width: 20, height })
test.each([
  ['across', across],
  ['down', down],
])('boxes that run on %s the plane are one box, and boxes that stand apart are not', (_way, box) => {
  const words = [box(10, 40), box(50.4, 5), box(55, 50)]
  expect([sideBySide(words), sideBySide([...words].reverse())]).toEqual([[box(10, 95)], [box(10, 95)]])
  const parted = [box(200, 40), { ...across(10, 60), y: 400 }]
  const askew = [0, 30, 60].map((at) => ({ x: at, y: at, width: 30, height: 30 }))
  expect([sideBySide(parted), sideBySide(askew)]).toEqual([parted, askew])
})
