import { type Box, type Ground, GROUNDS_APART, groundsOf, type Point, type Slot } from './layout'

const WINDOWS_APART: Point = { x: 28, y: 60 }
const ROUNDS = 200
type Window = Box & { id: string }
function clearOf(a: Box, b: Box, apart: Point): Point | null {
  const right = a.x + a.w + apart.x - b.x
  const left = b.x + b.w + apart.x - a.x
  const down = a.y + a.h + apart.y - b.y
  const up = b.y + b.h + apart.y - a.y
  if (Math.min(right, left, down, up) <= 0.5) return null
  const x = b.x + b.w / 2 >= a.x + a.w / 2 ? right : -left
  const y = b.y + b.h / 2 >= a.y + a.h / 2 ? down : -up
  return Math.abs(x) * (apart.y / apart.x) <= Math.abs(y) ? { x, y: 0 } : { x: 0, y }
}
function spotFor(one: Box, placed: readonly Box[], apart: Point): Point {
  const free = ({ x, y }: Point) => placed.every((other) => clearOf({ ...one, x, y }, other, apart) === null)
  if (free(one)) return one
  const off = ({ x, y }: Point) => Math.hypot(x - one.x, y - one.y)
  const spots = placed.flatMap((other) => {
    const [right, left] = [other.x + other.w + apart.x, other.x - apart.x - one.w]
    const [below, above] = [other.y + other.h + apart.y, other.y - apart.y - one.h]
    return [one, other].flatMap(({ x, y }) => [
      { x: right, y },
      { x: left, y },
      { x, y: below },
      { x, y: above },
    ])
  })
  return spots.sort((a, b) => off(a) - off(b)).find(free) ?? one
}
export function settled<T extends Window>(
  windows: readonly T[],
  still: ReadonlySet<string>,
  together = false,
  apart = WINDOWS_APART,
): T[] {
  const out = windows.map((one) => ({ ...one }))
  const fixed = (one: T) => together && still.has(one.id)
  for (let round = 0, moved = true; moved && round < ROUNDS; round++) {
    moved = false
    for (const [i, a] of out.entries()) {
      for (const b of out.slice(i + 1)) {
        const away = fixed(a) && fixed(b) ? null : clearOf(a, b, apart)
        if (!away) continue
        const share = still.has(a.id) ? 1 : still.has(b.id) ? 0 : 0.5
        b.x += away.x * share
        b.y += away.y * share
        a.x -= away.x * (1 - share)
        a.y -= away.y * (1 - share)
        moved = true
      }
    }
  }
  const placed = out.filter(fixed)
  for (const one of [...out.filter(({ id }) => still.has(id)), ...out.filter(({ id }) => !still.has(id))]) {
    if (fixed(one)) continue
    const { x, y } = spotFor(one, placed, apart)
    placed.push(Object.assign(one, { x, y }))
  }
  return out
}
const NOTHING: ReadonlyMap<string, Box> = new Map()
export function parted(
  windows: readonly Slot[],
  spaceOf: (paneId: string) => string | undefined,
  held = NOTHING,
): Slot[] {
  const taking = new Set(windows.filter((one) => held.has(one.id)).map((one) => one.paneId))
  const lying = windows.map((one) => ({ ...one, ...held.get(one.id) }))
  const among = lying.filter((one) => taking.has(one.paneId))
  const roomy = new Map(settled(among, new Set(held.keys()), true).map((one) => [one.id, one]))
  const within = lying.map((one) => roomy.get(one.id) ?? one)
  const off = new Map(
    [...new Set(within.map((one) => spaceOf(one.paneId)))].flatMap((space) => {
      const grounds = groundsOf(within.filter((one) => spaceOf(one.paneId) === space))
      return settled(grounds, taking, true, GROUNDS_APART).map(({ id, x, y }, i) => {
        const from = grounds[i] ?? { x, y }
        return [id, { x: x - from.x, y: y - from.y }] as const
      })
    }),
  )
  return within.map((one) => {
    const by = off.get(one.paneId)
    return by ? { ...one, x: one.x + by.x, y: one.y + by.y } : one
  })
}
export function readsBefore(a: Box, b: Box): number {
  const down = a.y + a.h / 2 - (b.y + b.h / 2)
  return Math.abs(down) < Math.min(a.h, b.h) / 2 ? a.x + a.w / 2 - (b.x + b.w / 2) : down
}
const KEEPS = 16
export function groundUnder(grounds: readonly Ground[], box: Box, now: string | null): string | null {
  const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2]
  const far = ({ id, x, y, w, h }: Ground) =>
    Math.hypot(Math.max(x - cx, 0, cx - x - w), Math.max(y - cy, 0, cy - y - h)) - (id === now ? KEEPS : 0)
  return [...grounds].sort((a, b) => far(a) - far(b))[0]?.id ?? null
}
export function stripPlace(strip: readonly string[], id: string, before: string | null): number | null {
  const back = strip.filter((one) => one !== id)
  const found = before === null ? -1 : back.indexOf(before)
  const into = found < 0 ? back.length : found
  return strip.indexOf(id) === into ? null : into
}
