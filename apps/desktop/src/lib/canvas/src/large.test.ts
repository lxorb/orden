import { describe, expect, test } from 'vitest'
import type { Canvas, CanvasNode, InkStroke } from '@orden/markdown/canvas'

const { linearSteps } = await import('../../../../../../scripts/steps')
const { aligned, distributed } = await import('./arrange')
const { hitAt, movedBy, reach, removed, subset } = await import('../../plane/src/api')

const planes = new Map<string, Canvas>()
function plane(count: number, rows = false): Canvas {
  const name = `${count} ${rows}`
  const held = planes.get(name)
  if (held) return held
  const [across, down] = rows ? [0, 300] : [300, 0]
  const cards: CanvasNode[] = Array.from({ length: count }, (_, at) => ({
    id: `c${at}`,
    type: 'text',
    x: at * across,
    y: at * down,
    width: 250,
    height: 150,
    text: `card ${at}`,
  }))
  const groups: CanvasNode[] = Array.from({ length: Math.ceil(count / 10) }, (_, at) => ({
    id: `g${at}`,
    type: 'group',
    x: at * 10 * across - 10,
    y: at * 10 * down - 10,
    width: 9 * across + 270,
    height: 9 * down + 170,
  }))
  const ink: InkStroke[] = Array.from({ length: count }, (_, at) => ({
    id: `s${at}`,
    tool: 'pen',
    color: '#000000',
    size: 2,
    points: [
      {
        x: at * across + 20,
        y: at * down + 20,
        pressure: 0.5,
        tiltX: 0,
        tiltY: 0,
        t: 0,
      },
      {
        x: at * across + 60,
        y: at * down + 40,
        pressure: 0.5,
        tiltX: 0,
        tiltY: 0,
        t: 1,
      },
    ],
  }))
  const edges = cards.map((card, at) => ({
    id: `e${at}`,
    fromNode: card.id,
    toNode: `c${(at + 1) % count}`,
  }))
  const made: Canvas = { nodes: [...groups, ...cards], edges, ink, at: {}, gone: {} }
  planes.set(name, made)
  return made
}
const everything = (canvas: Canvas) => [
  ...canvas.nodes.map((node) => node.id),
  ...canvas.edges.map((edge) => edge.id),
  ...canvas.ink.map((stroke) => stroke.id),
]
describe('a plane of thousands of cards, all picked, in groups', () => {
  test.each([false, true])('carries every group’s cards and ink along, in rows: %s', (rows) => {
    const canvas = plane(100, rows)
    const going = reach(canvas, ['g0'])
    expect([...going].filter((id) => id.startsWith('c')).sort()).toEqual(
      ['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9'].sort(),
    )
    expect(going.has('s0')).toBe(true)
    expect(going.has('c10')).toBe(false)
  })
  test.each([false, true])('moves in steps that grow with the plane, not its square, in rows: %s', (rows) => {
    linearSteps((count) => movedBy(plane(count, rows), everything(plane(count, rows)), 5, 5), 3200)
  })
  test('lines up and spreads out in steps that grow with the plane', () => {
    linearSteps((count) => aligned(plane(count), everything(plane(count)), 'left'), 3200)
    linearSteps((count) => distributed(plane(count), everything(plane(count)), 'x'), 3200)
  })
  test('is deleted and copied in steps that grow with the plane', () => {
    linearSteps((count) => removed(plane(count), everything(plane(count))), 3200)
    linearSteps((count) => subset(plane(count), everything(plane(count))), 3200)
  })
  test('answers the pointer in steps that grow with the plane', () => {
    linearSteps(
      (count) =>
        hitAt(
          {
            canvas: plane(count),
            picked: everything(plane(count)),
            box: null,
            scale: 1,
            ported: null,
            ports: true,
            coarse: false,
            lassoed: false,
            near: () => [],
          },
          { x: -5000, y: -5000 },
        ),
      3200,
    )
  })
})
