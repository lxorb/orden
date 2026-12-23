import { getStrokePoints } from 'perfect-freehand'
import { describe, expect, test } from 'vitest'
import { INK_TOOLS, type InkPoint, type InkStroke, packed, strokeOf } from '@orden/markdown/canvas'
import { bounds, type Box, type Point } from './geometry'
import {
  cardsInLasso,
  assisted,
  erased,
  forceOf,
  INK_STYLES,
  inkOpacity,
  inkPath,
  leadPoint,
  nearStroke,
  outlineOf,
  penFelt,
  rubbedPath,
  simplified,
  strokeBox,
  strokesInLasso,
  tidied,
  tidyShape,
  tiltOf,
  traceInk,
  transformed,
} from './ink'
import { laidThrough, smoothed } from './laid'

const at = (x: number, y: number): Point => ({ x, y })
const point = (x: number, y: number, pressure = 0.5, t = 0): InkPoint => ({ x, y, pressure, tiltX: 0, tiltY: 0, t })
const row = (count: number, make: (step: number) => InkPoint) => Array.from({ length: count }, (_, step) => make(step))
const line = (count: number) => row(count, (step) => point(step, 0, 0.5, step * 4))
const stroke = (points: InkPoint[], over: Partial<InkStroke> = {}): InkStroke => ({
  ...{ id: 's', tool: 'pen', color: '#000000', size: 4, points },
  ...over,
})
const xs = (one: InkStroke | undefined) => one?.points.map((each) => each.x)
const circle = row(40, (step) => {
  const turn = (step / 39) * Math.PI * 2
  return point(100 + Math.cos(turn) * 50, 100 + Math.sin(turn) * 50)
})
const arc = (count: number, radius = 60) =>
  row(count, (step) => {
    const angle = (step / (count - 1)) * Math.PI
    return point(Math.cos(angle) * radius, -Math.sin(angle) * radius, 0.5 + 0.25 * Math.sin(angle * 3), step * 6)
  })
function inBox(ring: readonly Point[], box: Box, said = '') {
  for (const one of ring) {
    expect(one.x, said).toBeGreaterThanOrEqual(box.x)
    expect(one.x, said).toBeLessThanOrEqual(box.x + box.width)
    expect(one.y, said).toBeGreaterThanOrEqual(box.y)
    expect(one.y, said).toBeLessThanOrEqual(box.y + box.height)
  }
}
function drawn(ring: Point[], per = 6): Point[] {
  const out: Point[] = []
  let from = at(0, 0)
  traceInk(ring, {
    moveTo: (x, y) => {
      from = { x, y }
      out.push(from)
    },
    quadraticCurveTo: (cx, cy, x, y) => {
      for (let one = 1; one <= per; one++) {
        const share = one / per
        const rest = 1 - share
        out.push({
          x: rest * rest * from.x + 2 * rest * share * cx + share * share * x,
          y: rest * rest * from.y + 2 * rest * share * cy + share * share * y,
        })
      }
      from = { x, y }
    },
    closePath: () => undefined,
  })
  return out
}
function apart(one: Point[], other: Point[]): { mean: number; worst: number } {
  const gaps = one.map((here) =>
    other.reduce((near, there) => Math.min(near, Math.hypot(here.x - there.x, here.y - there.y)), Infinity),
  )
  return { mean: gaps.reduce((sum, gap) => sum + gap, 0) / Math.max(1, gaps.length), worst: Math.max(0, ...gaps) }
}
describe('the outline of a stroke', () => {
  test('is a ring round the points inside its box for every tool, a ribbon for the flat nib', () => {
    for (const tool of INK_TOOLS) {
      const one = stroke(line(12), { tool })
      expect(outlineOf(one).length, tool).toBeGreaterThan(3)
      inBox(outlineOf(one), strokeBox(one), tool)
    }
    expect(outlineOf(stroke(line(8), { tool: 'calligraphy' }))).toHaveLength(16)
  })
  test('is drawn as a quadratic through every point of the ring, from middle to middle', () => {
    const traced = (ring: Point[]) => {
      const said: string[] = []
      traceInk(ring, {
        moveTo: (x, y) => said.push(`M ${x} ${y}`),
        quadraticCurveTo: (cx, cy, x, y) => said.push(`Q ${cx} ${cy} ${x} ${y}`),
        closePath: () => said.push('Z'),
      })
      return said
    }
    expect(traced([at(0, 0), at(10, 0), at(10, 10)])).toEqual(['M 5 5', 'Q 0 0 5 0', 'Q 10 0 10 5', 'Q 10 10 5 5', 'Z'])
    for (const empty of [[], [at(0, 0), at(1, 1)]]) expect(traced(empty)).toEqual([])
  })
  test('keeps the shape perfect-freehand gives a finished stroke', () => {
    const along = (...far: number[]) => far.map((x) => point(x, 0, 0.2 + x / 1000))
    const each = [...Array.from({ length: 301 }, (_, x) => x), 300.5]
    for (const [points, steps] of [
      [along(0, 100.25, 200.75, 300.5), along(...each)],
      [along(0, 300.5), along(0, 300.5)],
    ] as const) {
      const theirs = getStrokePoints(
        steps.map(({ x, y, pressure }) => [x, y, pressure]),
        { size: 4, streamline: 0.5, last: true },
      )
      const ours = laidThrough(stroke(points), 0.5, points)
      const shape = (row: typeof ours) =>
        row.map((one) => [one.point[0], one.pressure, one.runningLength].map((is) => Math.round(is * 1e6)))
      expect(shape(ours)).toEqual(shape(theirs))
    }
  })
  test('keeps the corner of a line made of steps of exactly one pixel', () => {
    const steps = row(121, (step) => point(Math.min(step, 60), Math.max(0, step - 60)))
    const away = drawn(outlineOf(stroke(steps))).map(({ x, y }) => Math.min(Math.abs(y), Math.abs(x - 60)))
    expect(Math.max(...away)).toBeLessThan(4)
  })
})
describe('a click or a tap leaves a dot, not a smear', () => {
  const span = (ring: readonly Point[]) => {
    const box = bounds(ring.map((one) => ({ ...one, width: 0, height: 0 })))
    if (!box) throw new Error('nothing was drawn')
    return { ...box, middle: at(box.x + box.width / 2, box.y + box.height / 2) }
  }
  const round = INK_TOOLS.filter((tool) => INK_STYLES[tool].nib === null)
  test.each([
    ['one sample', [point(5, 5)]],
    ['a move that went nowhere', [point(5, 5), point(5, 5)]],
    ['a hand held still', row(12, () => point(5, 5))],
    ['a hair of a wobble', [point(5, 5), point(5.04, 5), point(5.04, 5.04)]],
  ])('%s is round and sits where it was put, at every width', (_what, points) => {
    for (const tool of round) {
      for (const size of [0.5, INK_STYLES[tool].size, 30]) {
        const dot = span(outlineOf(stroke(points, { tool, size })))
        const said = `${tool} ${size}`
        expect(Math.abs(dot.width - dot.height), said).toBeLessThan(size * 0.03 + 0.05)
        expect(Math.hypot(dot.middle.x - 5, dot.middle.y - 5), said).toBeLessThan(size * 0.02 + 0.05)
        expect(dot.width, said).toBeGreaterThan(size * 0.9)
        expect(dot.width, said).toBeLessThan(size * 1.02 + 0.05)
      }
    }
  })
  test('is a dash under a flat nib, also one held still', () => {
    const flat = (...points: InkPoint[]) => outlineOf(stroke(points, { tool: 'calligraphy', size: 9 }))
    const ring = flat(point(0, 0))
    expect(ring).toHaveLength(4)
    expect(flat(point(0, 0), point(0, 0))).toEqual(ring)
    const angle = ((INK_STYLES.calligraphy.nib ?? 0) * Math.PI) / 180
    const turned = span(
      ring.map((one) => ({
        x: one.x * Math.cos(angle) + one.y * Math.sin(angle),
        y: one.y * Math.cos(angle) - one.x * Math.sin(angle),
      })),
    )
    expect(turned.height).toBeGreaterThan(0)
    expect(turned.height).toBeLessThan(turned.width / 2)
    expect(Math.hypot(turned.middle.x, turned.middle.y)).toBeLessThan(0.5)
  })
  test('is where a tap on it lands', () => {
    const dot = stroke([point(0, 0)], { size: 6 })
    expect(nearStroke(dot, at(1, 1), 1)).toBe(true)
    expect(nearStroke(dot, at(40, 40), 1)).toBe(false)
  })
  test('a mark too short to taper is as broad as the nib and no broader', () => {
    for (const tool of round) {
      const size = INK_STYLES[tool].size
      for (const far of [0.1, 0.5, 1, 2, 2.9]) {
        const box = span(outlineOf(stroke([point(0, 0), point(far / 2, 0), point(far, 0)], { tool, size })))
        expect(box.height, `${tool} ${far}`).toBeGreaterThan(size * 0.9)
        expect(box.height, `${tool} ${far}`).toBeLessThan(size * 1.02)
        expect(box.width, `${tool} ${far}`).toBeLessThan((size + far) * 1.02)
        expect(box.x, `${tool} ${far}`).toBeGreaterThan(-size * 0.52)
      }
    }
  })
  test('a hand that wobbled a pixel or two on the screen is kept as one point, at any zoom', () => {
    for (const scale of [0.1, 1, 8]) {
      for (const tool of INK_TOOLS) {
        const kept = (down: number) => {
          const points = [point(0, 0, 0.1), point(1 / scale, 1 / scale, 0.6), point(0, down / scale, 0.4)]
          return tidied(stroke(points, { tool }), scale).points
        }
        expect(kept(2), `${tool} ${scale}`).toEqual([point(0, 0, 0.6)])
        expect(kept(4).length, `${tool} ${scale}`).toBeGreaterThan(1)
      }
    }
  })
})
describe('a stroke written down against the stroke that was drawn', () => {
  test('paints within a fraction of a unit of it, for every tool', () => {
    for (const tool of INK_TOOLS) {
      for (const size of [3, 8, 18]) {
        const live = stroke(arc(400, 20 * size), { tool, size })
        const gap = apart(drawn(outlineOf(tidied(live, 1))), drawn(outlineOf(live)))
        expect(gap.mean, `${tool} ${size}`).toBeLessThan(0.5)
        expect(gap.worst, `${tool} ${size}`).toBeLessThan(2)
      }
    }
  }, 120_000)
  test('does not depend on how densely the pen was sampled', () => {
    const [slow, fast] = [600, 60].map((count) => drawn(outlineOf(stroke(arc(count), { size: 6 }))))
    expect(apart(fast!, slow!).mean).toBeLessThan(0.5)
  })
  test('has no corner in a curve however few points it has left', () => {
    const one = stroke(arc(400), { size: 6 })
    const few = tidied(one, 1)
    expect(few.points.length).toBeLessThan(one.points.length / 2)
    const shape = drawn(outlineOf(few))
    const turns = shape.slice(2).map((after, index) => {
      const [before, here] = [shape[index]!, shape[index + 1]!]
      const turn = Math.abs(
        Math.atan2(after.y - here.y, after.x - here.x) - Math.atan2(here.y - before.y, here.x - before.x),
      )
      return Math.min(turn, 2 * Math.PI - turn)
    })
    expect(Math.max(...turns.filter((turn) => turn <= 2))).toBeLessThan(0.2)
  })
})
describe('the box a stroke covers', () => {
  test('holds every point, with room for the nib', () => {
    const box = strokeBox(stroke([point(0, 0), point(100, 50)], { size: 10 }))
    expect(box).toEqual({ x: -10, y: -10, width: 120, height: 70 })
  })
  test('holds the curve drawn between samples far apart', () => {
    const turning = row(6, (step) => point(Math.cos(step * 0.7) * 100, Math.sin(step * 0.7) * 100, 1))
    const fast = stroke(turning, { tool: 'brush', size: 7 })
    inBox(outlineOf(fast), strokeBox(fast))
  })
  test('is near where the line looks like it is, the nib counted', () => {
    const one = stroke([point(0, 0), point(100, 0)])
    expect(nearStroke(one, at(50, 1), 0)).toBe(true)
    expect(nearStroke(one, at(50, 20), 0)).toBe(false)
    expect(nearStroke(one, at(50, 20), 20)).toBe(true)
    expect(nearStroke(one, at(5000, 5000), 5)).toBe(false)
  })
})
describe('smoothing a stroke', () => {
  test('drops the middle of a straight run and keeps both ends and a corner', () => {
    expect(simplified(line(50), 0.5).map((one) => one.x)).toEqual([0, 49])
    const corner = simplified([...line(10), ...row(10, (step) => point(9, step + 1))], 0.5)
    expect(corner).toMatchObject([at(0, 0), at(9, 0), at(9, 10)])
  })
  test('carries the pressure of the points it keeps, and keeps one the pen leant on', () => {
    const leant = [point(0, 0, 0.2), point(1, 0, 0.9), point(2, 0, 0.4)]
    expect(simplified(leant, 0.5).map((one) => one.pressure)).toEqual([0.2, 0.4])
    expect(simplified(leant, 0.5, 4)).toHaveLength(3)
  })
  test('uses the nib as the measure, so a fat pen is smoothed harder', () => {
    const wobbly = row(40, (step) => point(step, step % 2 === 0 ? 0 : 0.3))
    const [fine, fat] = [1, 20].map((size) => tidied(stroke(wobbly, { size }), 1).points.length)
    expect(fine).toBeGreaterThan(fat!)
  })
})
describe('the eraser', () => {
  const one = stroke(line(21), { size: 0 })
  const long = stroke([point(0, 0, 0.2, 0), point(100, 0, 0.8, 100)], { size: 2 })
  const dot = stroke([point(0, 0)], { size: 2 })
  test('leaves what it did not meet the same object, however near', () => {
    expect(erased(one, at(500, 500), 2)[0]).toBe(one)
    expect(erased(long, at(50, 11), 9)[0]).toBe(long)
    expect(erased(dot, at(50, 0), 9)[0]).toBe(dot)
  })
  test('rubbed through the middle leaves two ends, of which the first keeps the name', () => {
    const pieces = erased(one, at(10, 0), 2)
    expect(pieces.map((piece) => [piece.points[0]?.x, piece.points.at(-1)?.x])).toEqual([
      [0, 8],
      [12, 20],
    ])
    expect(pieces.map((piece) => piece.id === 's')).toEqual([true, false])
  })
  test('cuts a long segment where it meets it, with what the pen was doing there and a clock for each piece', () => {
    const pieces = erased(long, at(50, 0), 9)
    expect(pieces.map(xs)).toEqual([
      [0, 40],
      [60, 100],
    ])
    const [first, second] = pieces.map((piece) => piece.points)
    expect(first?.[1]?.pressure).toBeCloseTo(0.44)
    expect(first?.[1]?.t).toBeCloseTo(40)
    expect(second?.[0]?.pressure).toBeCloseTo(0.56)
    expect(second?.[0]?.t).toBe(0)
    expect(second?.[1]?.t).toBeCloseTo(40)
  })
  test('shortens a line from the end it is on, under the same name, and takes what it covers whole', () => {
    const pieces = erased(long, at(0, 0), 9)
    expect(pieces.map((piece) => piece.id)).toEqual(['s'])
    expect(xs(pieces[0])).toEqual([10, 100])
    expect(erased(one, at(10, 0), 100)).toEqual([])
    expect(erased(dot, at(0, 0), 9)).toEqual([])
  })
  test('goes between two of its events in steps of half its reach at most, ending where it is', () => {
    expect(rubbedPath(at(0, 0), at(15, 0), 10)).toEqual([at(5, 0), at(10, 0), at(15, 0)])
    expect(rubbedPath(at(0, 0), at(5, 0), 30)).toEqual([at(5, 0)])
  })
  test('takes a line near the edge of a swipe whole', () => {
    const swipe = [at(0, 0), ...rubbedPath(at(0, 0), at(100, 0), 10)]
    const left = swipe.reduce(
      (strokes, here) => strokes.flatMap((each) => erased(each, here, 10)),
      [stroke([point(0, 9.5), point(100, 9.5)], { size: 0 })],
    )
    for (const each of left) expect((each.points.at(-1)?.x ?? 0) - (each.points[0]?.x ?? 0)).toBeLessThan(0.1)
  })
})
describe('the lasso', () => {
  const loop = [at(0, 0), at(300, 0), at(300, 200), at(0, 200)]
  const card = (id: string, x: number) => ({ id, x, y: 10, width: 100, height: 50 })
  const cards = [card('in', 10), card('half', 220), card('out', 400)]
  const across = (id: string, x: number) => stroke([point(x, 50), point(x + 50, 50)], { id })
  test('catches a stroke or a card it went right round, and with partly a card whose middle is inside', () => {
    expect(strokesInLasso([across('in', 10), across('half', 280), across('out', 400)], loop)).toEqual(['in'])
    expect(cardsInLasso(cards, loop)).toEqual(['in'])
    expect(cardsInLasso(cards, loop, true)).toEqual(['in', 'half'])
  })
  test('of fewer than three points has caught nothing', () => {
    expect(strokesInLasso([across('in', 10)], loop.slice(0, 2))).toEqual([])
    expect(cardsInLasso(cards, loop.slice(0, 2))).toEqual([])
  })
})
const STILL = { dx: 0, dy: 0, sx: 1, sy: 1, turn: 0, about: at(0, 0) }
describe('moving and scaling ink', () => {
  const one = stroke([point(0, 0, 0.9), point(10, 0, 0.2)])
  test('carries every point by the same offset, and keeps the nib and the pressure', () => {
    const moved = transformed(one, { ...STILL, dx: 5, dy: -3 })
    expect(moved.points).toMatchObject([
      { x: 5, y: -3, pressure: 0.9 },
      { x: 15, y: -3, pressure: 0.2 },
    ])
    expect(moved.size).toBe(4)
  })
  test('grows the nib with the drawing, by the smaller of two scales, since a nib is round', () => {
    const bigger = transformed(one, { ...STILL, sx: 2, sy: 2 })
    expect([bigger.size, bigger.points.at(-1)?.x]).toEqual([8, 20])
    expect(transformed(one, { ...STILL, sx: 3 }).size).toBe(4)
  })
  test('turns about a point', () => {
    const turned = transformed(one, { ...STILL, turn: Math.PI / 2 }).points.at(-1)
    expect(turned?.x).toBeCloseTo(0)
    expect(turned?.y).toBeCloseTo(10)
  })
})
describe('what a held pen meant to draw', () => {
  const nearly = row(20, (step) => point(step * 5, step % 3 === 0 ? 0.4 : -0.4))
  const corners = [point(0, 0), point(100, 0), point(100, 100), point(0, 100), point(0, 0)]
  const box = corners.slice(1).flatMap((to, side) => {
    const from = corners[side]!
    return row(10, (step) => point(from.x + ((to.x - from.x) * step) / 10, from.y + ((to.y - from.y) * step) / 10))
  })
  test.each([
    ['a nearly straight stroke', 'line', nearly, 2],
    ['a closed round stroke', 'ellipse', circle, 2],
    ['a closed cornered stroke', 'rectangle', box, 2],
    ['a wandering stroke', null, row(20, (step) => point(step * 5, Math.sin(step) * 30)), 2],
    ['a scribble too short to mean anything', null, line(4), 20],
  ] as const)('%s: %s', (_what, shape, points, size) => {
    expect(assisted(stroke([...points], { size }))).toBe(shape)
  })
  test('the tidied shape has the same ink and an even pressure', () => {
    const tidy = tidyShape(stroke(nearly, { size: 2, color: '#ff0000', tool: 'marker' }), 'line')
    expect(tidy).toMatchObject({ color: '#ff0000', tool: 'marker' })
    expect(tidy.points).toHaveLength(2)
    expect(new Set(tidy.points.map((one) => one.pressure)).size).toBe(1)
  })
  test('a tidied box keeps its straight sides inside its own box, for every tool', () => {
    for (const tool of INK_TOOLS) {
      const tidy = tidied(tidyShape(stroke(corners, { tool }), 'rectangle'), 1)
      inBox(outlineOf(tidy), strokeBox(tidy), tool)
    }
  })
  test('a tidied ring is a ring', () => {
    const radii = tidyShape(stroke(circle, { size: 2 }), 'ellipse').points.map((one) =>
      Math.hypot(one.x - 100, one.y - 100),
    )
    expect(Math.max(...radii) - Math.min(...radii)).toBeLessThan(1)
  })
})
test('a stroke lands as much of its colour as it says, or as its pen does by itself', () => {
  expect(inkOpacity(stroke(line(4), { opacity: 0.42 }))).toBe(0.42)
  expect(inkOpacity(stroke(line(4), { tool: 'highlighter' }))).toBe(INK_STYLES.highlighter.opacity)
})
describe('the guess at where the nib is going', () => {
  const before = point(0, 0)
  const nib = point(10, 0)
  test('is one point at most, never further ahead than the hand is moving, with all the sample said', () => {
    expect(leadPoint(before, nib, [point(12, 0), point(20, 0), point(40, 0)])).toHaveLength(1)
    const [led] = leadPoint(before, nib, [point(50, 0, 0.9, 42)])
    expect(led).toMatchObject({ pressure: 0.9, t: 42 })
    expect(led!.x).toBeLessThanOrEqual(20)
    expect(led!.x).toBeGreaterThan(10)
  })
  test('reaches as far as the hand moves in a frame, when the samples say when they were taken', () => {
    const led = (...guessed: InkPoint[]) => leadPoint(point(0, 0, 0.5, 100), point(4, 0, 0.5, 104), guessed)[0]?.x
    expect(led(point(12, 0, 0.5, 110), point(20, 0, 0.5, 116), point(60, 0, 0.5, 140))).toBe(20)
    expect(led(point(40, 0, 0.5, 112))).toBe(20)
  })
  test('is thrown away when it turns a corner, and kept round the curve of a letter', () => {
    for (const corner of [point(-20, 0), point(10, 40), point(12, 8)]) {
      expect(leadPoint(before, nib, [corner])).toEqual([])
    }
    expect(leadPoint(before, nib, [point(14, 3)])).toHaveLength(1)
  })
  test('is nothing with nothing to guess from, for a hand that has stopped, or a guess that goes nowhere', () => {
    const next = [point(20, 0)]
    expect(leadPoint(undefined, nib, next)).toEqual([])
    expect(leadPoint(before, undefined, next)).toEqual([])
    expect(leadPoint(before, nib, [])).toEqual([])
    expect(leadPoint(nib, nib, next)).toEqual([])
    expect(leadPoint(before, nib, [nib])).toEqual([])
  })
})
describe('one sample of one pen, whatever platform it came from', () => {
  const pen = { pointerType: 'pen', button: -1, buttons: 1, pressure: 0.7, tiltX: 8, tiltY: -3 }
  const plain = { pressure: 0.5, tiltX: 0, tiltY: 0 }
  test('is pressed as hard as it says, lifted by a gain below one, and in the middle when it says nothing', () => {
    expect(forceOf(0.25, 0.8)).toBeGreaterThan(0.25)
    expect(forceOf(1, 0.8)).toBe(1)
    for (const nothing of [0, -1, Number.NaN]) expect(forceOf(nothing, 1)).toBe(0.5)
  })
  test('is an S Pen: pressure and two tilts, taken as they came', () => {
    expect(penFelt(pen, { flat: false, gain: 1 })).toEqual({ pressure: 0.7, tiltX: 8, tiltY: -3 })
  })
  test('is an Apple Pencil: pressure through the gain, and the lean out of two angles', () => {
    const pencil = { ...pen, ...{ pressure: 0.25, tiltX: 0, tiltY: 0, altitudeAngle: Math.PI / 4, azimuthAngle: 0 } }
    const felt = penFelt(pencil, { flat: false, gain: 0.8 })
    expect(felt.tiltX).toBe(45)
    expect(felt.pressure).toBeGreaterThan(0.25)
  })
  test('is a USI pen whose pressure says nothing: drawn at the width of the nib', () => {
    expect(penFelt({ ...pen, pressure: 0.03, tiltX: 0, tiltY: 0 }, { flat: true, gain: 1 })).toEqual(plain)
  })
  test('is a finger or a mouse: the middle of the range, level, and no gain', () => {
    for (const pointerType of ['touch', 'mouse']) {
      const felt = penFelt({ ...pen, pointerType, button: 0, pressure: 0 }, { flat: false, gain: 0.8 })
      expect(felt).toEqual(plain)
    }
  })
  test.each([
    [45, 0, 45, 0],
    [45, 90, 0, 45],
    [0, 0, 90, 0],
    [0, 90, 0, 90],
    [0, 180, -90, 0],
    [0, 270, 0, -90],
    [0, 45, 90, 90],
  ])('%i up and %i round leans %i and %i', (up, round, tiltX, tiltY) => {
    const angles = { altitudeAngle: (up * Math.PI) / 180, azimuthAngle: (round * Math.PI) / 180 }
    expect(tiltOf({ ...plain, ...angles })).toEqual({ tiltX, tiltY })
    expect(tiltOf({ ...plain, tiltX: -34, tiltY: 12, ...angles })).toEqual({ tiltX: -34, tiltY: 12 })
  })
})
describe('a stroke reported coarsely', () => {
  test('is left exactly as it came when the samples are close together', () => {
    const dense = line(20)
    expect(smoothed(dense, 4)).toBe(dense)
  })
  test('has points put in where the hand went further than the nib is wide, and keeps its own', () => {
    const coarse = [point(0, 0), point(40, 0), point(80, 20), point(120, 60)]
    const out = smoothed(coarse, 4)
    expect(out.length).toBeGreaterThan(coarse.length)
    expect(out.filter((one) => coarse.some((was) => was.x === one.x && was.y === one.y))).toHaveLength(coarse.length)
    expect([out[0], out.at(-1)]).toEqual([coarse[0], coarse.at(-1)])
  })
  test('bows through a turn', () => {
    const put = smoothed([point(0, 0), point(40, 0), point(80, 40), point(80, 80)], 4).filter(
      (one) => one.x > 40 && one.x < 80,
    )
    expect(put.some((one) => Math.abs(one.y - (one.x - 40)) > 0.5)).toBe(true)
  })
  test('stays straight on a straight run, also where the pen turns a corner off it', () => {
    const run = smoothed([point(0, 0), point(40, 0), point(80, 0), point(120, 0)], 4)
    const cornered = smoothed([point(0, 0), point(300, 0), point(300, 3), point(300, 6)], 3)
    const before = cornered.filter((one) => one.x < 300)
    expect(before.length).toBeGreaterThan(2)
    for (const one of [...run, ...before]) expect(Math.abs(one.y), `${one.x}`).toBeLessThan(0.001)
  })
  test('carries everything the digitiser said along the curve', () => {
    const out = smoothed([point(0, 0, 0.2, 0), point(40, 0, 0.8, 40), point(80, 40, 0.4, 80)], 4)
    const middle = out.filter((one) => one.x > 0 && one.x < 40)
    expect(middle.length).toBeGreaterThan(0)
    for (const one of middle) {
      expect(one.pressure).toBeGreaterThanOrEqual(0.2)
      expect(one.pressure).toBeLessThanOrEqual(0.8)
      expect(one.t).toBeGreaterThanOrEqual(0)
      expect(one.t).toBeLessThanOrEqual(40)
    }
  })
  test('never runs away at a corner or between two samples in the same place', () => {
    for (const points of [
      [point(0, 0), point(60, 0), point(0, 6), point(60, 12)],
      [point(0, 0), point(0, 0), point(60, 0), point(60, 0)],
    ]) {
      const out = smoothed(points, 4)
      out.slice(1).forEach((to, index) => {
        expect(Math.hypot(to.x - out[index]!.x, to.y - out[index]!.y)).toBeLessThan(70)
      })
    }
  })
})
describe('a tapered pen', () => {
  const across = (ring: readonly Point[], x: number) => {
    const ys: number[] = []
    for (const [index, one] of ring.entries()) {
      const other = ring[(index + 1) % ring.length]
      if (!other || (one.x - x) * (other.x - x) > 0 || one.x === other.x) continue
      ys.push(one.y + ((other.y - one.y) * (x - one.x)) / (other.x - one.x))
    }
    return Math.max(...ys) - Math.min(...ys)
  }
  const shown = (tool: InkStroke['tool'], x: number, scale = 1) => {
    const points = row(67, (step) => point((step * 3) / scale, 0))
    const size = INK_STYLES[tool].size / scale
    return across(outlineOf(stroke(points, { tool, size })), x / scale) * scale
  }
  test.each(['fountain', 'pencil', 'brush'] as const)('%s shows the same at 25%% and 400%% as at 100%%', (tool) => {
    for (const scale of [0.25, 4]) expect(shown(tool, 25, scale)).toBeCloseTo(shown(tool, 25), 0)
  })
  test.each([
    [14, 30],
    [14, 60],
    [30, 40],
    [30, 120],
  ])('a brush of %s over %s keeps a body in the middle', (size, long) => {
    const points = row(41, (step) => point((step * long) / 40, 0))
    expect(across(outlineOf(stroke(points, { tool: 'brush', size })), long / 2) / size).toBeGreaterThan(0.3)
  })
  test('at the width it starts at keeps the taper it always had', () => {
    expect(shown('brush', 8)).toBeCloseTo(5.09, 1)
  })
})
describe('a stroke written while zoomed in', () => {
  const hook = row(60, (step) => {
    const turn = Math.max(0, step - 30) / 6
    return step < 30 ? point(0, step, 0.5, step) : point(6 - 6 * Math.cos(turn), 30 + 6 * Math.sin(turn), 0.5, step)
  })
  const kept = (one: InkStroke, scale: number) => {
    const tidy = tidied(one, scale)
    const read = strokeOf({ ...tidy, points: packed(tidy) })
    if (!read) throw new Error('nothing was kept')
    return read
  }
  const near = (scale: number, width: number, tool: InkStroke['tool'] = 'pen') => {
    const points = hook.map((one) => ({ ...one, x: one.x / scale, y: one.y / scale }))
    return kept(stroke(points, { tool, size: width / scale, unit: 1 / scale }), scale)
  }
  const onScreen = (one: InkStroke, scale: number) =>
    drawn(outlineOf(one)).map(({ x, y }) => ({ x: x * scale, y: y * scale }))
  test.each([2, 4, 5, 8, 10, 16, 32])('at %sx looks on screen as it does written at 1x, once kept', (scale) => {
    for (const tool of INK_TOOLS) {
      for (const width of scale > 16 ? [4, 8] : [2, 8]) {
        const plain = drawn(outlineOf(kept(stroke(hook, { tool, size: width }), 1)))
        const zoomed = onScreen(near(scale, width, tool), scale)
        expect(apart(zoomed, plain).mean, `${tool} ${width}`).toBeLessThan(0.5)
        expect(apart(plain, zoomed).mean, `${tool} ${width}`).toBeLessThan(0.5)
      }
    }
  })
  test('keeps about as many points as one written at 1x', () => {
    const plain = kept(stroke(hook, { size: 2 }), 1).points.length
    for (const scale of [4, 8, 16]) expect(near(scale, 2).points.length).toBeLessThan(plain * 1.3)
  })
  test('keeps its shape in a drawing made of paths', () => {
    const one = near(16, 2)
    expect(inkPath(outlineOf(one), one.unit)).toMatch(/\.\d{3}/)
    expect(inkPath(outlineOf(stroke(hook)))).not.toMatch(/\.\d{2}/)
  })
  test('is the same shape after it is moved, cut or shrunk, and one written at 1x stays as plain as it was', () => {
    const one = near(16, 2)
    expect(kept(transformed(one, { ...STILL, dx: 1 / 3 }), 16).unit).toBe(one.unit)
    expect(erased(one, at(0, 1), 0.1).map((piece) => piece.unit)).toEqual([one.unit, one.unit])
    const plain = stroke(hook, { size: 2 })
    const shrunk = kept(transformed(plain, { ...STILL, sx: 1 / 16, sy: 1 / 16 }), 16)
    expect(apart(onScreen(shrunk, 16), drawn(outlineOf(plain))).mean).toBeLessThan(0.5)
    expect(kept(transformed(plain, { ...STILL, dx: 1 / 3, turn: 0.2 }), 1)).not.toHaveProperty('unit')
  })
})
