import { beforeAll, describe, expect, test, vi } from 'vitest'
import { INK_TOOLS, type InkPoint, type InkStroke } from '@orden/markdown/canvas'
import { awayFromSegment } from './geometry'

type Ring = { x: number; y: number }[]
const traced = vi.hoisted(() => ({ rings: [] as { x: number; y: number }[][] }))
vi.mock('./ink', async (original) => {
  const ink = await original<typeof import('./ink')>()
  return {
    ...ink,
    traceInk: (ring: Ring, sink: { ring?: Ring }) => {
      sink.ring = ring
      traced.rings.push(ring)
    },
  }
})
class Path {
  ring: Ring = []
  parts: Path[] = []
  addPath(one: Path) {
    this.parts.push(one)
  }
}
beforeAll(() => vi.stubGlobal('Path2D', Path))
const { LiveInk, CHUNK } = await import('./live')
const { outlineOf } = await import('./ink')
const { drawnFrom, drawnOn } = await import('./api')
const curve = (count: number, step = 1.4): InkPoint[] =>
  Array.from({ length: count }, (_, at) => ({
    x: at * step * 0.6 + Math.cos(at * 0.12) * 30,
    y: Math.sin(at * 0.12) * 40,
    pressure: 0.5 + 0.3 * Math.sin(at * 0.07),
    tiltX: 0,
    tiltY: 0,
    t: at * 4,
  }))
const stroke = (tool: InkStroke['tool'], points: InkPoint[], size = 4): InkStroke => ({
  id: 'live',
  tool,
  color: 'ink',
  size,
  points,
})
function inside(ring: Ring, x: number, y: number): boolean {
  let winding = 0
  for (let one = 0; one < ring.length; one++) {
    const a = ring[one]
    const b = ring[(one + 1) % ring.length]
    if (!a || !b) continue
    if (a.y <= y !== b.y <= y) {
      const across = a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)
      if (across > x) winding += b.y > a.y ? 1 : -1
    }
  }
  return winding !== 0
}
function curved(ring: Ring): Ring {
  return ring.flatMap((at, one) => {
    const [came, next] = [ring.at(one - 1)!, ring[(one + 1) % ring.length]!]
    const from = { x: (came.x + at.x) / 2, y: (came.y + at.y) / 2 }
    const to = { x: (at.x + next.x) / 2, y: (at.y + next.y) / 2 }
    return [from, { x: (from.x + 2 * at.x + to.x) / 4, y: (from.y + 2 * at.y + to.y) / 4 }]
  })
}
function strays(rings: Ring[], from: Ring[]): number {
  let worst = 0
  for (const { x, y } of rings.flat()) {
    if (from.some((ring) => inside(ring, x, y))) continue
    let near = Infinity
    for (const ring of from) {
      ring.forEach((at, one) => (near = Math.min(near, awayFromSegment({ x, y }, ring.at(one - 1)!, at))))
    }
    worst = Math.max(worst, near)
  }
  return worst
}
function written(tool: InkStroke['tool'], points: InkPoint[], batch: number, size = 4) {
  const live = new LiveInk()
  const whole = { x: -1e4, y: -1e4, width: 2e4, height: 2e4 }
  let most = 0
  for (let to = batch; to <= points.length; to += batch) {
    live.follow(stroke(tool, points.slice(0, to), size))
    most = Math.max(most, live.outlined)
  }
  const path = live.over(whole) as unknown as Path
  return { rings: path.parts.map((part) => part.ring), most, live }
}
describe('a stroke being drawn', () => {
  const shapes: Record<string, InkPoint[]> = {
    'a dot': curve(1),
    'two samples': curve(2, 30),
    'a hair': curve(5, 0.05),
    'a short mark': curve(6),
    'a slow curve': curve(480),
    'a fast curve': curve(60, 14),
    'sharp turns': Array.from({ length: 90 }, (_, at) => ({ ...curve(90)[at]!, x: at * 3, y: at % 6 < 3 ? 0 : 45 })),
    'a long line': curve(900, 8),
  }
  const cases = INK_TOOLS.flatMap((tool) => Object.keys(shapes).map((shape) => [tool, shape] as const))
  test.each(cases)('has the outline the finished stroke has: %s, %s', (tool, shape) => {
    const points = shapes[shape] ?? []
    const { rings } = written(tool, points, shape === 'a slow curve' ? 4 : 1)
    const whole = [curved(outlineOf(stroke(tool, points)))]
    const live = rings.map(curved)
    const most = shape === 'sharp turns' || shape === 'a long line' ? 1.5 : 0.5
    expect(Math.max(strays(live, whole), strays(whole, live))).toBeLessThan(most)
  })
  test.each(INK_TOOLS)('costs the same however long the %s stroke gets', (tool) => {
    const short = written(tool, curve(400), 4).most
    const long = written(tool, curve(3200), 4).most
    expect(long).toBeLessThan(short * 1.5)
  })
  test('only what changed is dirty once the stroke is long', () => {
    const points = curve(1200)
    const live = new LiveInk()
    live.follow(stroke('pen', points.slice(0, 1196)))
    const dirty = live.follow(stroke('pen', points))
    expect(dirty?.width ?? 0).toBeLessThan((live.box?.width ?? 0) / 4)
  })
  test.each(INK_TOOLS)('a fast %s stroke reaches the pen at every sample and is never laid from its start', (tool) => {
    const [first, ...rest] = curve(60, 1.4).map((one, at) => ({ ...curve(480)[at * 8]!, t: one.t }))
    const live = new LiveInk()
    let line = drawnFrom(stroke(tool, [first!]))
    live.follow(line.stroke)
    let pieces = 0
    for (const sample of rest) {
      line = drawnOn(line, [sample])
      live.follow(line.stroke)
      const { parts } = live.over({ x: -1e4, y: -1e4, width: 2e4, height: 2e4 }) as unknown as Path
      const near = parts.flatMap(({ ring }) => ring.map((one) => Math.hypot(one.x - sample.x, one.y - sample.y)))
      expect(Math.min(...near)).toBeLessThan(8)
      expect(parts.length).toBeGreaterThanOrEqual(pieces)
      pieces = parts.length
    }
    expect(pieces).toBeGreaterThan(2)
    expect(live.outlined).toBeLessThan(CHUNK * 8)
  })
  test('a guess ahead is drawn and then forgotten', () => {
    const points = curve(40)
    const live = new LiveInk()
    const guess = { ...points[39]!, x: 400, y: 400 }
    const dirty = live.follow(stroke('pen', points), [guess])
    expect((dirty?.x ?? 0) + (dirty?.width ?? 0)).toBeGreaterThan(390)
    const next = live.follow(stroke('pen', points))
    expect((next?.x ?? 0) + (next?.width ?? 0)).toBeGreaterThan(390)
    expect((live.box?.x ?? 0) + (live.box?.width ?? 0)).toBeLessThan(200)
  })
  test('another stroke, a tidied shape or another pen starts again and clears what was there', () => {
    const points = curve(600)
    for (const other of [
      stroke(
        'pen',
        curve(6).map((one) => ({ ...one, x: one.x + 500 })),
      ),
      stroke('pen', points, 9),
      stroke('brush', points),
    ]) {
      const live = new LiveInk()
      live.follow(stroke('pen', points))
      const was = live.box
      const dirty = live.follow(other)
      expect(dirty?.x ?? 0).toBeLessThanOrEqual(was?.x ?? 0)
      expect((dirty?.x ?? 0) + (dirty?.width ?? 0)).toBeGreaterThanOrEqual((was?.x ?? 0) + (was?.width ?? 0) - 1e-6)
    }
  })
  test.each([4, 16])('drawn at %sx is laid as it is at 1x', (scale) => {
    const points = curve(480)
    const closer = points.map((one) => ({ ...one, x: one.x / scale, y: one.y / scale }))
    for (const tool of INK_TOOLS) {
      const plain = new LiveInk()
      const zoomed = new LiveInk()
      for (const to of [2, 40, 480]) {
        plain.follow(stroke(tool, points.slice(0, to), 4))
        zoomed.follow({ ...stroke(tool, closer.slice(0, to), 4 / scale), unit: 1 / scale })
        expect(zoomed.outlined, `${tool} ${to}`).toBe(plain.outlined)
        expect((zoomed.box?.width ?? 0) * scale, `${tool} ${to}`).toBeCloseTo(plain.box?.width ?? 0, 6)
      }
    }
  })
  test('a dot and a pen held still show', () => {
    const still = (count: number) => Array.from({ length: count }, () => ({ ...curve(1)[0]! }))
    for (const count of [1, 2, 3, 40]) {
      for (const tool of INK_TOOLS) {
        const live = new LiveInk()
        expect(live.follow(stroke(tool, still(count))), `${tool} ${count}`).not.toBeNull()
      }
    }
  })
  test('a short mark under the pen is as broad as the nib and no broader', () => {
    for (const tool of INK_TOOLS.filter((one) => one !== 'calligraphy')) {
      for (const size of [0.5, 2, 4]) {
        for (const count of [1, 2, 3, 6, 12]) {
          const points = Array.from({ length: count }, (_, at) => ({
            ...curve(1)[0]!,
            x: at * 0.2,
            y: 0,
            pressure: 0.5,
          }))
          const live = new LiveInk()
          live.follow(stroke(tool, points, size))
          const tall = live.box?.height ?? 0
          expect(tall, `${tool} ${size} ${count}`).toBeGreaterThan(size * 0.9)
          expect(tall, `${tool} ${size} ${count}`).toBeLessThan(size * 1.02)
        }
      }
    }
  })
  test('a piece is kept for good once it is long enough', () => {
    expect(CHUNK).toBeLessThan(200)
    const points = curve(1004)
    const live = new LiveInk()
    live.follow(stroke('pen', points.slice(0, 1000)))
    const counted = traced.rings.length
    live.follow(stroke('pen', points))
    expect(traced.rings.length - counted).toBeLessThanOrEqual(2)
  })
})
