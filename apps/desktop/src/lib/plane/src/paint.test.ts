import { beforeAll, describe, expect, test, vi } from 'vitest'
import type { InkStroke } from '@orden/markdown/canvas'
import type { Paintable } from './paint'

class CountingPath {
  held = 0
  moves = 0
  lines = 0
  curves = 0
  moveTo() {
    this.moves += 1
  }
  lineTo() {
    this.lines += 1
  }
  quadraticCurveTo() {
    this.curves += 1
  }
  closePath() {
    return undefined
  }
  addPath() {
    this.held += 1
  }
}
function context() {
  const fills: { strokes: number; colour: string; alpha: number; blend: string }[] = []
  const transforms: number[][] = []
  const lines: { path: CountingPath; width: number; colour: string }[] = []
  const ctx = {
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    strokeStyle: '',
    stroke: (path: CountingPath) => lines.push({ path, width: ctx.lineWidth, colour: ctx.strokeStyle }),
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '',
    setTransform: (...values: number[]) => transforms.push(values),
    clearRect: () => undefined,
    createPattern: () => null,
    fill: (path: CountingPath) =>
      fills.push({
        strokes: path.held,
        colour: ctx.fillStyle,
        alpha: ctx.globalAlpha,
        blend: ctx.globalCompositeOperation,
      }),
  }
  return { ctx: ctx as unknown as Paintable, fills, lines, transforms }
}
beforeAll(() => {
  vi.stubGlobal('Path2D', CountingPath)
})
const { fillInk, firstSeen, origin, outlinePicked, paintable, paintLive, PICKED_REACH, paintSketch, strokesFilled } =
  await import('./paint')
test('ink is drawn by the processor, as a graphics card smooths an edge in only a few steps', () => {
  const getContext = vi.fn(() => null)
  paintable({ getContext } as unknown as HTMLCanvasElement)
  expect(getContext).toHaveBeenCalledWith('2d', { willReadFrequently: true })
})
function stroke(id: string, x: number, overrides: Partial<InkStroke> = {}): InkStroke {
  return {
    id,
    tool: 'pen',
    color: 'ink',
    size: 3,
    points: [0, 1, 2].map((step) => ({
      x: x + step * 8,
      y: 100,
      pressure: 0.5,
      tiltX: 0,
      tiltY: 0,
      t: step * 10,
    })),
    ...overrides,
  }
}
const view = (x: number, y: number, scale = 1) => ({
  camera: { x, y, scale },
  width: 800,
  height: 600,
  ratio: 1,
})
describe('one fill of some strokes', () => {
  test('fills once per kind of ink, however many strokes there are', () => {
    const strokes = Array.from({ length: 300 }, (_, one) => stroke(`s${one}`, one * 2))
    strokes[7] = { ...strokes[7]!, tool: 'fountain' }
    strokes[9] = { ...strokes[9]!, color: 'red' }
    const { ctx, fills } = context()
    const before = strokesFilled()
    fillInk(ctx, strokes, {}, () => 0)
    expect(fills).toHaveLength(3)
    expect(fills.reduce((sum, one) => sum + one.strokes, 0)).toBe(300)
    expect(strokesFilled() - before).toBe(300)
  })
  test('two opacities of one pen are two fills, so neither comes out at the other', () => {
    const { ctx, fills } = context()
    fillInk(ctx, [stroke('a', 0), stroke('b', 10, { opacity: 0.4 })], {}, () => 0)
    expect(fills.map((one) => one.alpha).sort()).toEqual([0.4, 1])
  })
  test('fills the kinds in the order it is given, not the order it meets them', () => {
    const { ctx, fills } = context()
    const order = new Map([
      ['highlighter\nyellow\n0.32', 0],
      ['pen\nink\n1', 1],
    ])
    fillInk(
      ctx,
      [stroke('word', 0), stroke('mark', 0, { tool: 'highlighter', color: 'yellow' })],
      { yellow: 'Y', ink: 'I' },
      (kind) => order.get(kind) ?? order.size,
    )
    expect(fills.map((one) => one.colour)).toEqual(['Y', 'I'])
    expect(fills[0]?.blend).toBe('multiply')
  })
  test('the order kinds first appear in is the plane order', () => {
    const order = firstSeen([stroke('a', 0, { color: 'red' }), stroke('b', 0), stroke('c', 0, { color: 'red' })])
    expect([...order.keys()]).toEqual(['pen\nred\n1', 'pen\nink\n1'])
  })
})
describe('where the plane lands on a layer', () => {
  test('in whole device pixels, whatever the camera', () => {
    const at = origin({
      camera: { x: 10.37, y: -4.21, scale: 1.3 },
      width: 801,
      height: 599,
      ratio: 1.25,
    })
    expect(Number.isInteger(at.x)).toBe(true)
    expect(Number.isInteger(at.y)).toBe(true)
  })
  test('the stroke under the pen is one fill of its own ink, however many pieces it is drawn in', () => {
    const { ctx, fills } = context()
    const path = new Path2D()
    paintLive(ctx, stroke('live', 0, { tool: 'highlighter', color: 'yellow' }), path, { yellow: 'Y' })
    expect(fills).toEqual([{ strokes: 0, colour: 'Y', alpha: 0.32, blend: 'multiply' }])
  })
})
describe('a thumbnail', () => {
  test('paints what is in view in one go, once per kind', () => {
    const inside = Array.from({ length: 50 }, (_, one) => stroke(`in${one}`, one * 4))
    const outside = Array.from({ length: 50 }, (_, one) => stroke(`out${one}`, 50_000 + one * 4))
    const { ctx, lines } = context()
    paintSketch(ctx, [...inside, ...outside], view(100, 100), {})
    expect(lines).toHaveLength(1)
    expect(lines[0]?.path.moves).toBe(50)
  })
  test('draws a stroke as a line through points a pixel apart, not its outline', () => {
    const points = Array.from({ length: 400 }, (_, at) => ({
      x: at,
      y: 100 + (at % 2),
      pressure: 0.5,
      tiltX: 0,
      tiltY: 0,
      t: at,
    }))
    const long = { ...stroke('long', 0), size: 6, points }
    const { ctx, lines } = context()
    paintSketch(ctx, [long], view(200, 100, 0.1), {})
    expect(lines[0]?.path.lines).toBeLessThanOrEqual(50)
    expect(lines[0]?.path.lines).toBeGreaterThanOrEqual(35)
    expect(lines[0]?.path.curves).toBe(0)
    expect(lines[0]?.width).toBe(6)
  })
  test('a dot is still drawn', () => {
    const dot = { ...stroke('dot', 0), points: [stroke('dot', 0).points[0]!] }
    const { ctx, lines } = context()
    paintSketch(ctx, [dot], view(0, 100, 0.1), {})
    expect(lines[0]?.path.lines).toBe(1)
  })
})
describe('the mark on picked strokes', () => {
  test('rings each picked stroke in the accent with a gap of the ground colour, so it shows on any page in any theme', () => {
    const { ctx, lines } = context()
    outlinePicked(ctx, [stroke('a', 0), stroke('b', 40)], new Set(['b']), 1.5, {
      accent: '#e0895c',
      surface: '#221d18',
    })
    expect(lines.map((one) => [one.colour, one.width])).toEqual([
      ['#e0895c', 1.5 * PICKED_REACH * 2],
      ['#221d18', 1.5 * PICKED_REACH],
    ])
  })
  test('marks nothing when nothing is picked', () => {
    const { ctx, lines } = context()
    outlinePicked(ctx, [stroke('a', 0)], new Set(), 2, { accent: '#e0895c', surface: '#221d18' })
    expect(lines).toEqual([])
  })
})
