import { expect, test } from 'vitest'
import { type Bubble, bubblesOf, CLEAR, crownOf, PAD, pathOf, wobbleOf } from './bubble'
import { type Box, least, most } from './layout'

type Point = readonly [number, number]
const between = ([ax, ay]: Point, [bx, by]: Point, f: number): Point => [ax + (bx - ax) * f, ay + (by - ay) * f]
const ring = (points: readonly Point[], i: number): Point => points.at(i % points.length) ?? [0, 0]
function walked(one: Bubble): Point[] {
  const [, ...curves] = pathOf(one.points)
    .split(/[MCZ]/)
    .filter(Boolean)
    .map((curve) => curve.split(' ').map(Number))
  const points = curves.flatMap((curve, i): Point[] => {
    const [ax, ay] = (curves.at(i - 1) ?? []).slice(-2) as [number, number]
    const [bx = 0, by = 0, cx = 0, cy = 0, dx = 0, dy = 0] = curve
    return Array.from({ length: 8 }, (_, k): Point => {
      const [t, u] = [k / 8, 1 - k / 8]
      const at = (a: number, b: number, c: number, d: number) =>
        u ** 3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t ** 3 * d
      return [at(ax, bx, cx, dx), at(ay, by, cy, dy)]
    })
  })
  return points.flatMap((a, i) => {
    const b = ring(points, i + 1)
    const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2))
    return Array.from({ length: steps }, (_, k) => between(a, b, k / steps))
  })
}
function holds(poly: readonly Point[], [x, y]: Point): boolean {
  const crossed = poly.filter(([xi, yi], i) => {
    const [xj, yj] = ring(poly, i + 1)
    return yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
  })
  return crossed.length % 2 === 1
}
const encloses = (poly: readonly Point[], boxes: readonly Box[], by: number): boolean =>
  boxes.every(({ x, y, w, h }) => {
    const corners: Point[] = [
      [x - by, y - by],
      [x + w + by, y - by],
      [x + w + by, y + h + by],
      [x - by, y + h + by],
    ]
    return corners.every((a, i) => [0, 0.25, 0.5, 0.75].every((f) => holds(poly, between(a, ring(corners, i + 1), f))))
  })
const overlap = (a: readonly Point[], b: readonly Point[]) =>
  a.some((one) => holds(b, one)) || b.some((one) => holds(a, one))
function tightest(poly: readonly Point[]): number {
  const radii = poly.flatMap((b, i) => {
    const [a, c] = [ring(poly, i + poly.length - 5), ring(poly, i + 5)]
    const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2
    const sides = [Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - b[0], c[1] - b[1])]
    const long = Math.hypot(c[0] - a[0], c[1] - a[1])
    return area < 1e-9 ? [] : [((sides[0] ?? 0) * (sides[1] ?? 0) * long) / (4 * area)]
  })
  return least(radii)
}
function straightest(poly: readonly Point[]): number {
  const flat = (i: number, j: number) => {
    const [[ax, ay], [bx, by]] = [ring(poly, i), ring(poly, j)]
    const long = Math.hypot(bx - ax, by - ay) || 1
    for (let k = i + 1; k < j; k++) {
      const [px, py] = ring(poly, k)
      if (Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / long > 2) return false
    }
    return true
  }
  let longest = 0
  for (let i = 0; i < poly.length; i += 3) {
    let j = i + 2
    while (j < i + poly.length && flat(i, j)) j++
    longest = Math.max(longest, j - 1 - i)
  }
  return longest / poly.length
}
const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h })
test('wherever its windows lie it holds every one of them, hugs them, and is round all the way', () => {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let round = 0; round < 60; round++) {
    const boxes = Array.from({ length: 1 + (round % 5) }, () =>
      box(random() * 900 - 300, random() * 700 - 200, 240 + random() * 400, 160 + random() * 240),
    )
    const [one] = bubblesOf([boxes])
    const poly = one ? walked(one) : []
    const [left, top] = [least(boxes.map(({ x }) => x)), least(boxes.map(({ y }) => y))]
    const [right, bottom] = [most(boxes.map(({ x, w }) => x + w)), most(boxes.map(({ y, h }) => y + h))]
    const past = PAD + 4 + 0.25 * (Math.max(right - left, bottom - top) / 2 + PAD)
    expect(encloses(poly, boxes, CLEAR / 2)).toBe(true)
    expect(least(poly.map(([x]) => x))).toBeGreaterThan(left - past)
    expect(most(poly.map(([, y]) => y))).toBeLessThan(bottom + past)
    expect(tightest(poly)).toBeGreaterThan(40)
    expect(crownOf(one?.points ?? []).y).toBeLessThan(top - CLEAR / 2)
  }
})
test('round a long list it holds every window and is hardly wider than round a short one', () => {
  const list = (rows: number) =>
    Array.from({ length: rows * 2 }, (_, i) => box((i % 2) * 440, (i >> 1) * 450, 400, 400))
  const wide = (rows: number) => {
    const poly = bubblesOf([list(rows)]).flatMap(walked)
    expect(encloses(poly, list(rows), CLEAR / 2)).toBe(true)
    expect(tightest(poly)).toBeGreaterThan(40)
    return most(poly.map(([x]) => x)) - least(poly.map(([x]) => x))
  }
  for (const rows of [7, 50]) expect(wide(rows)).toBeLessThan(1.1 * wide(2))
})
test('round rows of windows it has no long straight edge', () => {
  const row = (count: number, y: number, x = 0) =>
    Array.from({ length: count }, (_, i) => box(x + i * 440, y, 400, 260))
  const layouts = [
    row(1, 0),
    row(3, 0),
    [...row(2, 0), ...row(1, 340, 220)],
    [...row(4, 0), ...row(3, 340, 220)],
    [...row(4, 0), ...row(4, 340), ...row(3, 680, 220)],
  ]
  for (const boxes of layouts) for (const one of bubblesOf([boxes])) expect(straightest(walked(one))).toBeLessThan(0.2)
})
test('two that would overlap squeeze round each other, and never overlap, however close their windows are', () => {
  for (const gap of [70, 40, 20, 8]) {
    const groups = [[box(0, 0, 300, 200)], [box(300 + gap, 60, 300, 200), box(300 + gap, 300, 200, 120)]]
    const [a = [], b = []] = bubblesOf(groups).map(walked)
    expect(overlap(a, b)).toBe(false)
    for (const [i, poly] of [a, b].entries())
      expect(encloses(poly, groups[i] ?? [], Math.min(CLEAR / 2, gap / 2 - 5))).toBe(true)
  }
})
test('touching bubbles stay round where they meet: no corner and no long shared wall', () => {
  const wide = [box(0, 0, 1200, 780), box(1240, 0, 1200, 780)]
  const beside = [2700, 3560].flatMap((x) => [-100, 480].map((y) => box(x, y, 820, 520)))
  const small = [[box(0, 0, 800, 500)], [box(900, 150, 300, 200)]]
  for (const groups of [[wide, beside], small]) {
    const [a = [], b = []] = bubblesOf(groups).map(walked)
    expect(overlap(a, b)).toBe(false)
    for (const [i, poly] of [a, b].entries()) {
      expect(encloses(poly, groups[i] ?? [], CLEAR / 2)).toBe(true)
      expect(tightest(poly)).toBeGreaterThan(40)
    }
    const near = a.filter(([x, y]) => b.some(([u, v]) => Math.hypot(u - x, v - y) < 16)).map(([, y]) => y)
    if (groups !== small) expect(most(near) - least(near)).toBeLessThan(0.3 * 1100)
  }
})
test('a bubble wobbles by a few pixels over time, back where it began after each round', () => {
  for (const size of [80, 400, 2400]) {
    const frames = wobbleOf(size, 0.37).map((one) => String(one.transform))
    const off = frames.map((frame) => {
      const [turn = 0, sx = 1, sy = 1] = (frame.match(/-?\d+(\.\d+)?/g) ?? []).map(Number)
      return size * (Math.max(Math.abs(sx - 1), Math.abs(sy - 1)) + (Math.abs(turn) * Math.PI) / 180)
    })
    expect(frames.at(-1)).toBe(frames[0])
    expect(most(off)).toBeGreaterThan(1)
    expect(most(off)).toBeLessThan(12)
  }
  expect(wobbleOf(400, 0.1)[5]?.transform).not.toBe(wobbleOf(400, 0.6)[5]?.transform)
})
