import type { Box, Point, Slot } from './layout'

const APART_X = 28
const APART_Y = 60
const ROUNDS = 200
type Window = Box & { id: string }
function clearOf(a: Box, b: Box): Point | null {
  const right = a.x + a.w + APART_X - b.x
  const left = b.x + b.w + APART_X - a.x
  const down = a.y + a.h + APART_Y - b.y
  const up = b.y + b.h + APART_Y - a.y
  if (Math.min(right, left, down, up) <= 0.5) return null
  const x = b.x + b.w / 2 >= a.x + a.w / 2 ? right : -left
  const y = b.y + b.h / 2 >= a.y + a.h / 2 ? down : -up
  return Math.abs(x) * (APART_Y / APART_X) <= Math.abs(y) ? { x, y: 0 } : { x: 0, y }
}
function spotFor(one: Box, placed: readonly Box[]): Point {
  const free = ({ x, y }: Point) => placed.every((other) => clearOf({ ...one, x, y }, other) === null)
  if (free(one)) return one
  const off = ({ x, y }: Point) => Math.hypot(x - one.x, y - one.y)
  const spots = placed.flatMap((other) => {
    const [right, left] = [other.x + other.w + APART_X, other.x - APART_X - one.w]
    const [below, above] = [other.y + other.h + APART_Y, other.y - APART_Y - one.h]
    return [one, other].flatMap(({ x, y }) => [
      { x: right, y },
      { x: left, y },
      { x, y: below },
      { x, y: above },
    ])
  })
  return spots.sort((a, b) => off(a) - off(b)).find(free) ?? one
}
export function settled<T extends Window>(windows: readonly T[], still: ReadonlySet<string>, together = false): T[] {
  const out = windows.map((one) => ({ ...one }))
  const fixed = (one: T) => together && still.has(one.id)
  for (let round = 0, moved = true; moved && round < ROUNDS; round++) {
    moved = false
    for (const [i, a] of out.entries()) {
      for (const b of out.slice(i + 1)) {
        const away = fixed(a) && fixed(b) ? null : clearOf(a, b)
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
    const { x, y } = spotFor(one, placed)
    placed.push(Object.assign(one, { x, y }))
  }
  return out
}
export function roomFor<T extends Window>(
  windows: readonly T[],
  held: ReadonlyMap<string, Box>,
  mate: (id: string) => boolean,
): T[] {
  const lying = windows.map((one) => ({ ...one, ...held.get(one.id) }))
  const among = lying.filter((one) => held.has(one.id) || mate(one.id))
  const moved = new Map(settled(among, new Set(held.keys()), true).map((one) => [one.id, one]))
  return lying.map((one) => moved.get(one.id) ?? one)
}
export function readsBefore(a: Box, b: Box): number {
  const down = a.y + a.h / 2 - (b.y + b.h / 2)
  return Math.abs(down) < Math.min(a.h, b.h) / 2 ? a.x + a.w / 2 - (b.x + b.w / 2) : down
}
export function stripLanding(
  slots: readonly Slot[],
  id: string,
  box: Box,
): { paneId: string; before: string | null } | null {
  const others = slots.filter((one) => one.id !== id)
  const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2]
  const far = (one: Slot) =>
    Math.hypot(Math.max(one.x - cx, 0, cx - (one.x + one.w)), Math.max(one.y - cy, 0, cy - (one.y + one.h)))
  const nearest = [...others].sort((a, b) => far(a) - far(b))[0]
  if (!nearest) return null
  const { paneId } = nearest
  const after = others
    .filter((one) => one.paneId === paneId)
    .sort(readsBefore)
    .find((one) => readsBefore(box, one) < 0)
  return { paneId, before: after?.id ?? null }
}
export function stripPlace(strip: readonly string[], id: string, before: string | null): number | null {
  const back = strip.filter((one) => one !== id)
  const found = before === null ? -1 : back.indexOf(before)
  const into = found < 0 ? back.length : found
  return strip.indexOf(id) === into ? null : into
}
