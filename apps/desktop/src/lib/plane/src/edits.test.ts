import { describe, expect, test } from 'vitest'
import {
  coloured,
  connected,
  copied,
  grouped,
  grownWithWords,
  LEAST_TEXT,
  locking,
  movedBy,
  pasted,
  placedAt,
  reattached,
  removed,
  resizedPick,
  sized,
  subset,
  wordsChanged,
  wordsLook,
  ungrouped,
  withEnds,
  withLabel,
  withText,
} from './edits'
import { type Canvas, type CanvasNode, emptyCanvas, type InkStroke, type TextNode } from '@orden/markdown/canvas'
import { stamped } from '@orden/markdown/canvas-stamp'
import { type Box, GRID } from './geometry'

function card(id: string, x = 0, y = 0, width = 100, height = 100): CanvasNode {
  return { id, type: 'text', x, y, width, height, text: id }
}
function canvasOf(nodes: CanvasNode[], edges: Canvas['edges'] = []): Canvas {
  return { nodes, edges, ink: [], at: {}, gone: {} }
}
const positions = (canvas: Canvas) => canvas.nodes.map((node) => [node.id, node.x, node.y])
describe('moving cards', () => {
  const canvas = canvasOf([card('a'), card('b', 200, 0)])
  test('applies one offset to everything picked, so a selection keeps its shape', () => {
    const off = canvasOf([card('a', 3, 7), card('b', 45, 7)])
    const moved = movedBy(off, ['a', 'b'], GRID, 0)
    expect(positions(moved)).toEqual([
      ['a', 3 + GRID, 7],
      ['b', 45 + GRID, 7],
    ])
  })
  test('rounds to whole pixels, which is what the spec says a position is', () => {
    expect(positions(movedBy(canvas, ['a'], 10.6, -3.2))).toEqual([
      ['a', 11, -3],
      ['b', 200, 0],
    ])
  })
  test('moves ink alone by as little as asked, as a notebook zoomed far in drags it', () => {
    const stroke: InkStroke = {
      id: 's',
      tool: 'pen',
      color: 'ink',
      size: 2,
      points: [0, 10].map((x) => ({ x, y: 5, pressure: 0.5, tiltX: 0, tiltY: 0, t: 0 })),
    }
    const plane = { ...canvasOf([]), ink: [stroke] }
    const moved = movedBy(plane, ['s'], 0.31, -0.12)
    expect(moved.ink[0]!.points.map((one) => [one.x, one.y])).toEqual([
      [0.3, 4.9],
      [10.3, 4.9],
    ])
  })
})
describe('resizing what is picked', () => {
  test('changes the one card and nothing else', () => {
    const canvas = canvasOf([card('a'), card('b', 300, 0)])
    const wider = resizedPick(canvas, ['a'], 'se', GRID, 0)
    expect(wider.nodes[0]).toMatchObject({ width: 100 + GRID, height: 100 })
    expect(wider.nodes[1]).toBe(canvas.nodes[1])
  })
  test('scales several together, keeping each where it was in the box', () => {
    const canvas = canvasOf([card('a', 0, 0, 100, 100), card('b', 100, 0, 100, 100)])
    const wider = resizedPick(canvas, ['a', 'b'], 'e', 200, 0)
    expect(wider.nodes[0]).toMatchObject({ x: 0, width: 200 })
    expect(wider.nodes[1]).toMatchObject({ x: 200, width: 200 })
  })
  test('keeps the shape of the box when it is held', () => {
    const next = resizedPick(canvasOf([card('a', 0, 0, 100, 50)]), ['a'], 'se', 100, 0, true)
    expect(next.nodes[0]).toMatchObject({ width: 200, height: 100 })
  })
})
describe('deleting', () => {
  test('takes a group and what is inside it', () => {
    const canvas = canvasOf([
      { id: 'g', type: 'group', x: 0, y: 0, width: 400, height: 400 },
      card('in', 50, 50),
      card('out', 900, 900),
    ])
    expect(removed(canvas, ['g']).nodes.map((node) => node.id)).toEqual(['out'])
  })
  test('can also take an edge on its own', () => {
    const canvas = canvasOf([card('a'), card('b', 300, 0)], [{ id: 'ab', fromNode: 'a', toNode: 'b' }])
    const left = removed(canvas, ['ab'])
    expect(left.nodes).toHaveLength(2)
    expect(left.edges).toEqual([])
  })
})
describe('connecting two cards', () => {
  const canvas = canvasOf([card('a'), card('b', 300, 0)])
  test('records both sides', () => {
    const joined = connected(canvas, 'a', 'right', 'b', 'left').canvas
    expect(joined.edges[0]).toMatchObject({
      fromNode: 'a',
      fromSide: 'right',
      toNode: 'b',
      toSide: 'left',
    })
    expect(joined.edges[0]?.id).toMatch(/^[0-9a-f]{16}$/)
  })
  test('refuses a card to itself, and a card the canvas does not hold', () => {
    expect(connected(canvas, 'a', 'right', 'a', 'left').canvas).toBe(canvas)
    expect(connected(canvas, 'a', 'right', 'gone', 'left').canvas).toBe(canvas)
  })
  test('does not draw the same connector twice, and names the one that was there', () => {
    const once = connected(canvas, 'a', 'right', 'b', 'left')
    const again = connected(once.canvas, 'a', 'right', 'b', 'left')
    expect(again.canvas).toBe(once.canvas)
    expect(again.id).toBe(once.id)
    expect(connected(once.canvas, 'b', 'left', 'a', 'right').canvas.edges).toHaveLength(2)
    expect(connected(once.canvas, 'a', 'top', 'b', 'left').canvas.edges).toHaveLength(2)
  })
})
describe('copying and pasting', () => {
  const canvas = canvasOf(
    [card('a'), card('b', 300, 0), card('c', 900, 0)],
    [
      { id: 'ab', fromNode: 'a', toNode: 'b' },
      { id: 'bc', fromNode: 'b', toNode: 'c' },
    ],
  )
  test('takes the picked cards and the edges between them, and nothing else', () => {
    const taken = subset(canvas, ['a', 'b'])
    expect(taken.nodes.map((node) => node.id)).toEqual(['a', 'b'])
    expect(taken.edges.map((edge) => edge.id)).toEqual(['ab'])
  })
  test('gives what arrives fresh ids, and points the copied edges at them', () => {
    const made = pasted(canvas, subset(canvas, ['a', 'b']), 40, 40)
    const [first, second] = made.ids
    expect(made.ids).toHaveLength(2)
    expect(made.ids).not.toContain('a')
    expect(made.canvas.edges).toHaveLength(3)
    expect(made.canvas.edges[2]).toMatchObject({ fromNode: first, toNode: second })
  })
  test('moves what arrives by the offset it was given', () => {
    const made = pasted(canvas, subset(canvas, ['a']), 40, 60)
    const arrived = made.canvas.nodes.at(-1)
    expect(arrived).toMatchObject({ x: 40, y: 60 })
  })
  test('a duplicate lands a grid step along and is what ends up picked', () => {
    const made = copied(canvas, ['a'])
    const arrived = made.canvas.nodes.at(-1)
    expect(arrived).toMatchObject({ x: GRID, y: GRID })
    expect(made.ids).toEqual([arrived?.id])
  })
  test('nothing picked is nothing to copy', () => {
    expect(copied(canvas, []).canvas).toBe(canvas)
    expect(copied(canvas, []).ids).toEqual([])
  })
})
describe('colouring', () => {
  const canvas = canvasOf([card('a'), card('b', 300, 0)], [{ id: 'ab', fromNode: 'a', toNode: 'b' }])
  test('paints cards and connectors alike', () => {
    const painted = coloured(canvas, ['a', 'ab'], '3')
    expect(painted.nodes[0]?.color).toBe('3')
    expect(painted.nodes[1]?.color).toBeUndefined()
    expect(painted.edges[0]?.color).toBe('3')
  })
  test('takes the colour away rather than writing an empty one', () => {
    const painted = coloured(canvas, ['a'], '3')
    const bare = coloured(painted, ['a'], null)
    expect(bare.nodes[0]).not.toHaveProperty('color')
  })
})
test('giving things what they already have is no change, so undo gets no empty step', () => {
  const points = [0.1, 70.3].map((x) => ({ x, y: x / 3, pressure: 0.5, tiltX: 0, tiltY: 0, t: 0 }))
  const stroke: InkStroke = { id: 's', tool: 'pen', color: '3', size: 2, points }
  const group: CanvasNode = { id: 'g', type: 'group', x: 0, y: 0, width: 9, height: 9, label: 'Ideas', color: '3' }
  const edge = { id: 'ab', fromNode: 'a', toNode: 'b', color: '3', label: 'leads to' }
  const ends = { ...edge, id: 'said', fromEnd: 'none', toEnd: 'arrow' } as const
  const canvas = { ...canvasOf([group, card('a'), card('b')], [edge, ends]), ink: [stroke] }
  for (const after of [
    coloured(canvas, ['g', 'ab', 's'], '3'),
    coloured(canvas, ['a', 's'], null),
    withLabel(withLabel(canvas, 'g', 'Ideas '), 'ab', 'leads to'),
    withEnds(canvas, ['ab', 'said'], false, true),
    sized(canvas, ['s'], 2),
    locking(canvas, ['a'], false),
    withText(canvas, 'a', 'a'),
    wordsChanged(canvas, ['a'], { size: 13 }),
    wordsChanged(canvas, ['a'], { align: null }),
    movedBy(canvas, ['g', 'a', 's'], 0, 0),
    movedBy(canvas, [], 40, 40),
    resizedPick(canvas, ['a'], 'se', 0, 0),
  ])
    expect(stamped(canvas, after, 1)).toBe(canvas)
  expect(stamped(canvas, withEnds(canvas, ['said'], true, true), 1).at).toEqual({ said: 1 })
})
describe('the words on things', () => {
  test('go on a group and come off it again', () => {
    const canvas = canvasOf([{ id: 'g', type: 'group', x: 0, y: 0, width: 100, height: 100 }])
    expect(withLabel(canvas, 'g', 'Ideas').nodes[0]).toMatchObject({ label: 'Ideas' })
    expect(withLabel(withLabel(canvas, 'g', 'Ideas'), 'g', '  ').nodes[0]).not.toHaveProperty('label')
  })
  test('go on an edge the same way', () => {
    const canvas = canvasOf([card('a'), card('b', 300, 0)], [{ id: 'ab', fromNode: 'a', toNode: 'b' }])
    expect(withLabel(canvas, 'ab', 'leads to').edges[0]).toMatchObject({ label: 'leads to' })
    expect(withLabel(withLabel(canvas, 'ab', 'x'), 'ab', '').edges[0]).not.toHaveProperty('label')
  })
})
describe("a card's words", () => {
  test('are replaced', () => {
    expect(withText(canvasOf([card('a')]), 'a', 'new').nodes[0]).toMatchObject({ text: 'new' })
  })
})
describe('a card put down where the pointer was', () => {
  test('is centred on the point, with its corner on the grid', () => {
    expect(placedAt({ x: 100, y: 100 }, 200, 100)).toEqual({ x: 0, y: 60, width: 200, height: 100 })
  })
})
describe('the words inside a shape', () => {
  const shape = (): CanvasNode => ({
    id: 's',
    type: 'shape',
    shape: 'rhombus',
    x: 0,
    y: 0,
    width: 100,
    height: 60,
  })
  test('are written into it, and taken away rather than written empty', () => {
    const written = withText(canvasOf([shape()]), 's', 'Ready?')
    expect(written.nodes[0]).toMatchObject({ text: 'Ready?' })
    expect(withText(written, 's', '').nodes[0]).not.toHaveProperty('text')
  })
})
describe('grouping', () => {
  const canvas = canvasOf([card('a'), card('b', 300, 0)])
  test('puts a frame round everything picked, behind it', () => {
    const made = grouped(canvas, ['a', 'b'])
    const frame = made.canvas.nodes[0]
    expect(frame).toMatchObject({ id: made.id, type: 'group' })
    expect(frame!.x).toBeLessThan(0)
    expect(frame!.x + frame!.width).toBeGreaterThan(400)
  })
  test('carries what it holds when it is dragged, which is what a group is', () => {
    const made = grouped(canvas, ['a', 'b'])
    const moved = movedBy(made.canvas, [made.id], 50, 0)
    expect(positions(moved)).toEqual([
      [made.id, made.canvas.nodes[0]!.x + 50, made.canvas.nodes[0]!.y],
      ['a', 50, 0],
      ['b', 350, 0],
    ])
  })
  test('changes nothing at all with nothing picked', () => {
    expect(grouped(canvas, []).canvas).toBe(canvas)
  })
})
describe('ungrouping', () => {
  test('takes the frame away and leaves everything it held where it was, and picked', () => {
    const made = grouped(canvasOf([card('a'), card('b', 300, 0)]), ['a', 'b'])
    const undone = ungrouped(made.canvas, [made.id])
    expect(positions(undone.canvas)).toEqual([
      ['a', 0, 0],
      ['b', 300, 0],
    ])
    expect(undone.ids.sort()).toEqual(['a', 'b'])
  })
  test('changes nothing when nothing picked is a frame', () => {
    const canvas = canvasOf([card('a')])
    expect(ungrouped(canvas, ['a']).canvas).toBe(canvas)
  })
})
describe('moving an end of a connector', () => {
  const canvas = canvasOf(
    [card('a'), card('b', 300, 0), card('c', 0, 300)],
    [{ id: 'e', fromNode: 'a', fromSide: 'right', toNode: 'b', toSide: 'left' }],
  )
  test('takes that end to the card it was dropped on', () => {
    const next = reattached(canvas, 'e', 'to', 'c')
    expect(next.edges[0]).toMatchObject({ fromNode: 'a', toNode: 'c' })
    expect(next.edges[0]).not.toHaveProperty('toSide')
    expect(next.edges[0]).toMatchObject({ fromSide: 'right' })
  })
  test('moves the near end as readily as the far one', () => {
    expect(reattached(canvas, 'e', 'from', 'c').edges[0]).toMatchObject({
      fromNode: 'c',
      toNode: 'b',
    })
  })
  test('refuses an end dropped on the card at the other end', () => {
    expect(reattached(canvas, 'e', 'to', 'a')).toBe(canvas)
  })
  test('changes nothing for an end dropped back where it already was', () => {
    expect(reattached(canvas, 'e', 'to', 'b')).toBe(canvas)
  })
  test('changes nothing for a connector or a card that is not there', () => {
    expect(reattached(canvas, 'nope', 'to', 'c')).toBe(canvas)
    expect(reattached(canvas, 'e', 'to', 'nope')).toBe(canvas)
  })
})
describe('locking in place (#643)', () => {
  test('locks what it names, and lets it go again without a key left behind', () => {
    const before = canvasOf([card('a'), card('b')])
    const locked = locking(before, ['a'], true)
    expect(locked.nodes[0]).toEqual({ ...card('a'), locked: true })
    expect(locked.nodes[1]).toBe(before.nodes[1])
    expect(locking(locked, ['a'], false).nodes[0]).toEqual(card('a'))
  })
})
describe('words given a size or an alignment', () => {
  const card = { id: 'card', type: 'text', x: 0, y: 0, width: 100, height: 50, text: 'A card' } as const
  const bare = { ...card, id: 'bare', bare: true } as const
  const ink: InkStroke = { id: 'ink', tool: 'pen', color: '#000', size: 3, points: [] }
  const plane: Canvas = { ...emptyCanvas(), nodes: [card, bare], ink: [ink] }
  test('keep a size only where it is not the plain one for that kind', () => {
    const after = wordsChanged(plane, ['card', 'bare', 'ink'], { size: 16 })
    expect(after.nodes).toEqual([{ ...card, size: 16 }, bare])
    expect(after.ink[0]).toBe(ink)
    expect(wordsChanged(after, ['card'], { size: 13 }).nodes[0]).toEqual(card)
  })
  test('keep their size when the box around them is made larger or smaller', () => {
    const set = { ...bare, size: 20 }
    const hugging = { ...bare, id: 'hugging', x: 200, align: 'right', hug: 640 } as const
    const both: Canvas = { ...plane, nodes: [set, hugging] }
    expect(resizedPick(both, ['bare', 'hugging'], 'se', 300, 100).nodes).toEqual([
      { ...set, width: 200 },
      { ...hugging, x: 500 },
    ])
    expect(resizedPick(both, ['bare', 'hugging'], 'e', -200, 0).nodes).toEqual([
      { ...set, width: LEAST_TEXT },
      { ...hugging, x: 0 },
    ])
  })
  const measured = (sight: Box) => ({
    size: ({ text, hug = 0 }: TextNode) => ({ width: Math.min(hug, 20 + text.length * 7.3), height: 22 }),
    sight: () => sight,
  })
  const written = (canvas: Canvas, text: string, sight: Box) =>
    grownWithWords(canvas, withText(canvas, 'bare', text), measured(sight))
  test('reach the edge of the screen at most, and stand still when they are aligned there', () => {
    const phone = { x: -100, y: 0, width: 350, height: 600 }
    const fresh = { ...plane, nodes: [{ ...bare, width: LEAST_TEXT, hug: 0 }] }
    let canvas = written(fresh, 'word '.repeat(40), phone)
    const box = { x: 0, width: 250, hug: 250 }
    expect(canvas.nodes[0]).toMatchObject(box)
    for (const align of ['center', 'right', null] as const) {
      canvas = grownWithWords(canvas, wordsChanged(canvas, ['bare'], { align }), measured(phone))
      expect(canvas.nodes[0]).toMatchObject(box)
    }
    expect(written(canvas, 'word '.repeat(80), { ...phone, width: 4000 }).nodes[0]).toMatchObject(box)
    expect(written(fresh, 'word '.repeat(40), { ...phone, width: 110 }).nodes[0]).toMatchObject({ width: 160 })
  })
  test.each([
    [null, 0],
    ['center', 0.5],
    ['right', 1],
  ] as const)('aligned %s keep the point they were written at while their box follows them', (align, lean) => {
    let canvas: Canvas = { ...plane, nodes: [{ ...bare, hug: 0, ...(align ? { align } : {}) }] }
    for (const words of ['one', 'one long line', 'two', '這是一行中文', 'e', '']) {
      canvas = written(canvas, words, { x: -1000, y: 0, width: 2000, height: 600 })
      const { x, width } = canvas.nodes[0]!
      expect(x + width * lean).toBe(100 * lean)
      expect(width - (20 + words.length * 7.3)).toBeGreaterThanOrEqual(0)
      expect(width - (20 + words.length * 7.3)).toBeLessThan(2)
    }
  })
  test('align and come back to the left', () => {
    const centred = wordsChanged(plane, ['card'], { align: 'center' })
    expect(centred.nodes[0]).toEqual({ ...card, align: 'center' })
    expect(wordsLook(centred, ['ink', 'card'])).toEqual({ size: 13, align: 'center' })
    expect(wordsChanged(centred, ['card'], { align: null }).nodes[0]).toEqual(card)
  })
  test('look like nothing when no words are picked', () => {
    expect(wordsLook(plane, ['ink'])).toBeNull()
    expect(wordsLook(plane, ['bare'])).toEqual({ size: 16, align: null })
  })
})
