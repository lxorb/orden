import { type Canvas, noTimes, type Thing, timeIn } from './canvas'
import { type Touched, touchedBetween } from './canvas-diff'

export const TOMBSTONE_KEPT = 90 * 24 * 60 * 60 * 1000
const exact = new WeakSet<Record<string, number>>()
const onward = (now: number, was = 0, gone = 0): number => Math.max(now, was + 1, gone + 1)
export function stamped(before: Canvas, after: Canvas, now: number): Canvas {
  const touched = touchedBetween(before, after)
  const next = (id: string) => onward(now, timeIn(before.at, id), timeIn(before.gone, id))
  const at = noTimes()
  if (!touched.removed.length && exact.has(before.at)) Object.assign(at, before.at)
  else {
    for (const things of [after.nodes, after.edges, after.ink]) {
      for (const { id } of things) {
        const since = timeIn(before.at, id)
        if (since !== undefined) at[id] = since
      }
    }
  }
  for (const id of touched.changed) at[id] = next(id)
  exact.add(at)
  const gone = noTimes()
  for (const [id, since] of Object.entries(before.gone)) {
    if (at[id] === undefined && now - since < TOMBSTONE_KEPT) gone[id] = since
  }
  for (const id of touched.removed) {
    if (at[id] === undefined) gone[id] = next(id)
  }
  const out: Canvas = { ...after, at, gone }
  const moved = movesAfter(before.moved, touched, now)
  if (moved) out.moved = moved
  else delete out.moved
  return out
}
function movesAfter(
  was: Record<string, number> | undefined,
  { shifted, removed }: Touched,
  now: number,
): Record<string, number> | undefined {
  const gone = new Set(was ? removed.filter((id) => timeIn(was, id) !== undefined) : [])
  if (!shifted.length && !gone.size) return was
  const moved = noTimes()
  for (const [id, since] of Object.entries(was ?? {})) {
    if (!gone.has(id)) moved[id] = since
  }
  for (const id of shifted) moved[id] = onward(now, timeIn(was ?? {}, id))
  return Object.keys(moved).length ? moved : undefined
}
export const touchedIn = (canvas: Canvas, id: string) => timeIn(canvas.at, id) ?? timeIn(canvas.gone, id)
const sameTimes = (one: Record<string, number> = {}, other: Record<string, number> = {}): boolean =>
  [...Object.keys(one), ...Object.keys(other)].every((id) => timeIn(one, id) === timeIn(other, id))
export function stampedArrival(
  was: Canvas,
  arrived: Canvas,
  now = Date.now(),
): { canvas: Canvas; untimed: readonly string[] } {
  const held = new Map<string, Thing>([...was.nodes, ...was.edges, ...was.ink].map((thing) => [thing.id, thing]))
  const same = <T extends Thing>(thing: T): T => {
    const one = held.get(thing.id)
    return one && JSON.stringify(one) === JSON.stringify(thing) ? (one as T) : thing
  }
  const { nodes, edges, ink } = arrived
  const seen = stamped(was, { ...arrived, nodes: nodes.map(same), edges: edges.map(same), ink: ink.map(same) }, now)
  const told = (id: string) =>
    timeIn(arrived.at, id) !== timeIn(was.at, id) || timeIn(arrived.gone, id) !== timeIn(was.gone, id)
  const times = (name: 'at' | 'gone') => {
    const out = noTimes()
    for (const id of new Set([...Object.keys(seen[name]), ...Object.keys(arrived[name])])) {
      const when = timeIn((told(id) ? arrived : seen)[name], id)
      if (when !== undefined) out[id] = when
    }
    return out
  }
  const moved = sameTimes(was.moved, arrived.moved) ? seen.moved : arrived.moved
  return {
    canvas: { ...arrived, at: times('at'), gone: times('gone'), ...(moved ? { moved } : {}) },
    untimed: [...Object.keys(seen.at), ...Object.keys(seen.gone)].filter(
      (id) => !told(id) && touchedIn(seen, id) !== touchedIn(was, id),
    ),
  }
}
