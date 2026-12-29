import { most, type Point, type Size } from './layout'
import { at, gapOf, middleOf, moved, N, type Outline, WAYS } from './outline'

export interface Shaped {
  key: string
  outline: Outline
}
export const meets = (a: Outline, b: Outline, gap: number): boolean => gapOf(a, b) < gap - 0.01
const AROUND = 2
export function packed(
  items: readonly Shaped[],
  gap: number,
  taken: readonly Outline[] = [],
  middle: Point = { x: 0, y: 0 },
  wide = 1,
): Record<string, Point> {
  const placed = [...taken]
  const out: Record<string, Point> = {}
  for (const { key, outline } of items) {
    const own = middleOf(outline)
    const centred = { x: middle.x - own.x, y: middle.y - own.y }
    const free = (shift: Point) => {
      const there = moved(outline, shift.x, shift.y)
      return !placed.some((one) => meets(one, there, gap))
    }
    let best = centred
    if (!free(centred)) {
      let least = Infinity
      for (const one of placed) {
        const centre = middleOf(one)
        const base = { x: centre.x - own.x, y: centre.y - own.y }
        for (let i = 0; i < N; i += AROUND) {
          const [x, y] = WAYS[i] ?? [1, 0]
          const reach = gap + at(one, i) + at(outline, i + N / 2) - (base.x * x + base.y * y)
          const shift = { x: base.x + x * reach, y: base.y + y * reach }
          const off = Math.hypot((shift.x - centred.x) / wide, shift.y - centred.y)
          if (off >= least - 1e-6 || !free(shift)) continue
          best = shift
          least = off
        }
      }
    }
    placed.push(moved(outline, best.x, best.y))
    out[key] = best
  }
  return out
}
function clearAlong(pusher: Outline, box: Outline, x: number, y: number, gap: number): number {
  const clear = (by: number) => !meets(pusher, moved(box, x * by, y * by), gap)
  let [low, high] = [0, 64]
  while (!clear(high) && high < 1e6) high *= 2
  for (let i = 0; i < 30; i++) {
    const mid = (low + high) / 2
    if (clear(mid)) high = mid
    else low = mid
  }
  return high
}
export function pushedAside(
  held: Outline,
  others: readonly Shaped[],
  gap: number,
  was: Readonly<Record<string, Point>> = {},
): Record<string, Point> {
  const from = middleOf(held)
  const far = (shape: Outline) => {
    const { x, y } = middleOf(shape)
    return Math.hypot(x - from.x, y - from.y)
  }
  const all = others
    .map(({ key, outline }) => {
      const by = was[key] ?? { x: 0, y: 0 }
      return { key, by, shape: moved(outline, by.x, by.y) }
    })
    .sort((a, b) => far(a.shape) - far(b.shape))
  for (let pass = 0, moving = true; moving && pass <= all.length; pass++) {
    moving = false
    const pushers = [held]
    for (const one of all) {
      for (const pusher of pushers) {
        if (!meets(pusher, one.shape, gap)) continue
        const [a, b] = [middleOf(pusher), middleOf(one.shape)]
        const apart = Math.hypot(b.x - a.x, b.y - a.y)
        const [x, y] = apart > 1e-6 ? [(b.x - a.x) / apart, (b.y - a.y) / apart] : [1, 0]
        const by = clearAlong(pusher, one.shape, x, y, gap)
        one.by = { x: one.by.x + x * by, y: one.by.y + y * by }
        one.shape = moved(one.shape, x * by, y * by)
        moving = true
      }
      pushers.push(one.shape)
    }
  }
  return Object.fromEntries(
    all.filter(({ by }) => Math.abs(by.x) > 0.01 || Math.abs(by.y) > 0.01).map(({ key, by }) => [key, by]),
  )
}
const sum = (all: readonly number[]) => all.reduce((one, more) => one + more, 0)
const before = (all: readonly number[], gap: number) => all.map((_, i) => sum(all.slice(0, i)) + gap * i)
export function inRows(sizes: readonly Size[], gap: number, room: Size, smallest = 0): Point[] {
  let best = { zoom: -1, down: Infinity, at: [] as Point[] }
  for (let across = 1; across <= sizes.length; across++) {
    const down = Math.ceil(sizes.length / across)
    const wides = Array.from({ length: across }, (_, col) =>
      most(sizes.map((one, i) => (i % across === col ? one.w : 0))),
    )
    const talls = Array.from({ length: down }, (_, row) =>
      most(sizes.slice(row * across, (row + 1) * across).map((one) => one.h)),
    )
    const w = sum(wides) + gap * (across - 1)
    const h = sum(talls) + gap * (down - 1)
    const zoom = Math.min(room.w / Math.max(w, 1), Math.max(room.h / Math.max(h, 1), smallest))
    if (zoom < best.zoom - 1e-9 || (zoom <= best.zoom + 1e-9 && down >= best.down)) continue
    const [lefts, tops] = [before(wides, gap), before(talls, gap)]
    const at = sizes.map((one, i) => {
      const [col, row] = [i % across, Math.floor(i / across)]
      return {
        x: (lefts[col] ?? 0) + ((wides[col] ?? 0) - one.w) / 2,
        y: (tops[row] ?? 0) + ((talls[row] ?? 0) - one.h) / 2,
      }
    })
    best = { zoom, down, at }
  }
  return best.at
}
