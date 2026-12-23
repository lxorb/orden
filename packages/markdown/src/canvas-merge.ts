import { type Canvas, noTimes, readCanvas, type Thing, timeIn, writeCanvas } from './canvas'
import { holdsExtras, mergedExtras } from './canvas-extras'

export const TOMBSTONE_KEPT = 90 * 24 * 60 * 60 * 1000
const byId = <T extends Thing>(things: readonly T[]): Map<string, T> =>
  new Map(things.map((thing) => [thing.id, thing]))
const exact = new WeakSet<Record<string, number>>()
const onward = (now: number, was = 0, gone = 0): number => Math.max(now, was + 1, gone + 1)
export function stamped(before: Canvas, after: Canvas, now: number): Canvas {
  const changed: string[] = []
  const removed: string[] = []
  const shifted: string[] = []
  const touched = { changed, removed, shifted }
  diff(before.nodes, after.nodes, touched)
  diff(before.edges, after.edges, touched)
  diff(before.ink, after.ink, touched)
  const touchedIds = new Set(changed)
  const next = (id: string) => onward(now, timeIn(before.at, id), timeIn(before.gone, id))
  const at = noTimes()
  if (!removed.length && exact.has(before.at)) {
    Object.assign(at, before.at)
    for (const id of changed) at[id] = next(id)
  } else {
    const stamp = (id: string) => {
      const when = touchedIds.has(id) ? next(id) : timeIn(before.at, id)
      if (when !== undefined) at[id] = when
    }
    for (const things of [after.nodes, after.edges, after.ink]) for (const thing of things) stamp(thing.id)
  }
  exact.add(at)
  const gone = noTimes()
  for (const [id, since] of Object.entries(before.gone)) {
    if (at[id] !== undefined || now - since >= TOMBSTONE_KEPT) continue
    gone[id] = since
  }
  for (const id of removed) {
    if (at[id] === undefined) gone[id] = next(id)
  }
  const out: Canvas = { ...after, at, gone }
  const moved = movesAfter(before.moved, shifted, removed, now)
  if (moved) out.moved = moved
  else delete out.moved
  return out
}
const sameTimes = (one: Record<string, number> = {}, other: Record<string, number> = {}): boolean =>
  [...Object.keys(one), ...Object.keys(other)].every((id) => timeIn(one, id) === timeIn(other, id))
const thingsOf = ({ nodes, edges, ink }: Canvas) => byId<Thing>([...nodes, ...edges, ...ink])
const touchedIn = (canvas: Canvas, id: string) => timeIn(canvas.at, id) ?? timeIn(canvas.gone, id)
export function stampedArrival(
  was: Canvas,
  arrived: Canvas,
  now = Date.now(),
): { canvas: Canvas; untimed: readonly string[] } {
  const held = thingsOf(was)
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
function movesAfter(
  was: Record<string, number> | undefined,
  shifted: readonly string[],
  removed: readonly string[],
  now: number,
): Record<string, number> | undefined {
  const dropped = was ? removed.filter((id) => timeIn(was, id) !== undefined) : []
  if (!shifted.length && !dropped.length) return was
  const moved = noTimes()
  const gone = new Set(dropped)
  for (const [id, since] of Object.entries(was ?? {})) {
    if (!gone.has(id)) moved[id] = since
  }
  for (const id of shifted) moved[id] = onward(now, timeIn(was ?? {}, id))
  return Object.keys(moved).length ? moved : undefined
}
interface Touched {
  changed: string[]
  removed: string[]
  shifted: string[]
}
function diff<T extends Thing>(before: readonly T[], after: readonly T[], touched: Touched): void {
  const hunks = hunksOf(before, after)
  if (!hunks.length) return
  const [only] = hunks
  if (only && hunks.length === 1) {
    sorted(only.was, only.is, touched)
    return
  }
  const sides = { was: new Map<T, number>(), is: new Map<T, number>() }
  hunks.forEach((hunk, at) => {
    for (const thing of hunk.was) sides.was.set(thing, at)
    for (const thing of hunk.is) sides.is.set(thing, at)
  })
  const was = hunks.flatMap((hunk) => hunk.was)
  const is = hunks.flatMap((hunk) => hunk.is)
  if (sorted(was, is, touched, sides)) return
  const [span] = spanOf(before, after)
  if (span) sorted(span.was, span.is, touched)
}
function sorted<T extends Thing>(
  wasMiddle: readonly T[],
  isMiddle: readonly T[],
  touched: Touched,
  sides?: { was: ReadonlyMap<T, number>; is: ReadonlyMap<T, number> },
): boolean {
  if (wasMiddle.length === 0) {
    for (const thing of isMiddle) touched.changed.push(thing.id)
    return true
  }
  if (isMiddle.length === 0) {
    for (const thing of wasMiddle) touched.removed.push(thing.id)
    return true
  }
  const held = new Set(wasMiddle)
  const kept = new Set(isMiddle)
  const fresh = isMiddle.filter((thing) => !held.has(thing))
  const left = wasMiddle.filter((thing) => !kept.has(thing))
  const freshIds = new Map(fresh.map((thing) => [thing.id, thing]))
  const leftIds = new Map(left.map((thing) => [thing.id, thing]))
  if (sides) {
    for (const thing of isMiddle) {
      if (held.has(thing) && sides.was.get(thing) !== sides.is.get(thing)) return false
    }
    for (const [id, thing] of freshIds) {
      const was = leftIds.get(id)
      if (was && sides.was.get(was) !== sides.is.get(thing)) return false
    }
  }
  for (const thing of fresh) touched.changed.push(thing.id)
  for (const [id] of leftIds) {
    if (!freshIds.has(id)) touched.removed.push(id)
  }
  const was = wasMiddle.filter((thing) => kept.has(thing) || freshIds.has(thing.id))
  const both = isMiddle.filter((thing) => held.has(thing) || leftIds.has(thing.id))
  if (was.length === both.length && was.every((thing, at) => thing === both[at] || thing.id === both[at]?.id))
    return true
  const places = new Map(was.map((thing, index) => [thing.id, index]))
  const stayed = standing(both, (one, other) => (places.get(one.id) ?? 0) < (places.get(other.id) ?? 0))
  for (const [index, thing] of both.entries()) {
    if (!stayed.has(index)) touched.shifted.push(thing.id)
  }
  return true
}
export interface Hunk<T> {
  at: number
  was: readonly T[]
  is: readonly T[]
}
const REACH = 48
const HUNKS = 64
function resync<T>(before: readonly T[], from: number, after: readonly T[], to: number): [number, number] | null {
  const left = before.length - from
  const right = after.length - to
  for (let reach = 1; reach <= REACH; reach++) {
    for (let dropped = 0; dropped <= reach; dropped++) {
      const added = reach - dropped
      if (dropped > left || added > right) continue
      if (dropped === left && added === right) return [dropped, added]
      if (dropped < left && added < right && before[from + dropped] === after[to + added]) {
        return [dropped, added]
      }
    }
  }
  return null
}
function walked<T>(before: readonly T[], after: readonly T[]): Hunk<T>[] | null {
  const hunks: Hunk<T>[] = []
  let from = 0
  let to = 0
  while (from < before.length || to < after.length) {
    if (from < before.length && to < after.length && before[from] === after[to]) {
      from++
      to++
      continue
    }
    const step = resync(before, from, after, to)
    if (!step || hunks.length === HUNKS) return null
    const [dropped, added] = step
    hunks.push({
      at: to,
      was: before.slice(from, from + dropped),
      is: after.slice(to, to + added),
    })
    from += dropped
    to += added
  }
  return hunks
}
export function hunksOf<T>(before: readonly T[], after: readonly T[]): Hunk<T>[] {
  if (before === after) return []
  return walked(before, after) ?? spanOf(before, after)
}
function spanOf<T>(before: readonly T[], after: readonly T[]): Hunk<T>[] {
  let head = 0
  const shortest = Math.min(before.length, after.length)
  while (head < shortest && before[head] === after[head]) head++
  let tail = 0
  while (tail < shortest - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) {
    tail++
  }
  return [
    {
      at: head,
      was: before.slice(head, before.length - tail),
      is: after.slice(head, after.length - tail),
    },
  ]
}
export function standing<T extends object>(items: readonly T[], before: (one: T, other: T) => boolean): Set<number> {
  const starts: number[] = []
  const next: number[] = []
  for (let index = items.length - 1; index >= 0; index--) {
    const item = items[index]
    if (!item) continue
    let low = 0
    let high = starts.length
    while (low < high) {
      const middle = (low + high) >> 1
      const start = items[starts[middle] ?? 0]
      if (start && before(item, start)) low = middle + 1
      else high = middle
    }
    next[index] = starts[low - 1] ?? -1
    starts[low] = index
  }
  const out = new Set<number>()
  let at = starts[starts.length - 1] ?? -1
  while (at >= 0) {
    out.add(at)
    at = next[at] ?? -1
  }
  return out
}
const timeOf = (canvas: Canvas, id: string): number => timeIn(canvas.at, id) ?? 0
function later<T extends Thing | string>(ours: T, ourTime: number, theirs: T, theirTime: number): T {
  if (ourTime !== theirTime) return ourTime > theirTime ? ours : theirs
  if (ours === theirs) return ours
  return JSON.stringify(ours) <= JSON.stringify(theirs) ? ours : theirs
}
function mergeList<T extends Thing>(
  ours: readonly T[],
  theirs: readonly T[],
  ourCanvas: Canvas,
  theirCanvas: Canvas,
  gone: Record<string, number>,
): T[] {
  const mine = byId(ours)
  const yours = byId(theirs)
  const ourMove = (id: string) => timeIn(ourCanvas.moved ?? {}, id) ?? 0
  const theirMove = (id: string) => timeIn(theirCanvas.moved ?? {}, id) ?? 0
  const shared = (id: string) => mine.has(id) && yours.has(id) && ourMove(id) === theirMove(id)
  const ourList = [...mine.values()]
  const theirList = [...yours.values()]
  const anchors = settled(
    ourList,
    theirList,
    shared,
    (id) => timeOf(ourCanvas, id),
    (id) => timeOf(theirCanvas, id),
  )
  const ourGaps = gapsIn(ourList, shared, (id) => !yours.has(id) || ourMove(id) >= theirMove(id))
  const theirGaps = gapsIn(theirList, shared, (id) => !mine.has(id) || theirMove(id) >= ourMove(id))
  const touchedAt = (id: string) =>
    Math.max(ourMove(id), theirMove(id)) || Math.max(timeOf(ourCanvas, id), timeOf(theirCanvas, id))
  const out: T[] = []
  const keep = (id: string) => {
    const buried = gone[id]
    const ourTime = timeOf(ourCanvas, id)
    const theirTime = timeOf(theirCanvas, id)
    if (buried !== undefined && buried >= Math.max(ourTime, theirTime)) return
    const one = mine.get(id)
    const other = yours.get(id)
    const kept = one && other ? later(one, ourTime, other, theirTime) : (one ?? other)
    if (kept) out.push(kept)
  }
  for (let gap = 0; gap <= anchors.length; gap++) {
    const left = ourGaps[gap] ?? []
    const right = theirGaps[gap] ?? []
    let i = 0
    let j = 0
    while (i < left.length || j < right.length) {
      const one = left[i]
      const other = right[j]
      const first =
        one === undefined
          ? false
          : other === undefined
            ? true
            : touchedAt(one) === touchedAt(other)
              ? one < other
              : touchedAt(one) < touchedAt(other)
      if (first) i++
      else j++
      keep((first ? one : other) ?? '')
    }
    const anchor = anchors[gap]
    if (anchor !== undefined) keep(anchor)
  }
  return out
}
function settled(
  ours: readonly Thing[],
  theirs: readonly Thing[],
  shared: (id: string) => boolean,
  ourTime: (id: string) => number,
  theirTime: (id: string) => number,
): string[] {
  const one = ours.filter((thing) => shared(thing.id)).map((thing) => thing.id)
  const other = theirs.filter((thing) => shared(thing.id)).map((thing) => thing.id)
  if (one.every((id, index) => id === other[index])) return one
  const places = new Map(one.map((id, index) => [id, index]))
  other.forEach((id, index) => {
    const seen = places.get(id) ?? index
    const mine = ourTime(id)
    const yours = theirTime(id)
    places.set(id, yours > mine ? index : mine > yours ? seen : Math.min(seen, index))
  })
  return one.sort((a, b) => {
    const gap = (places.get(a) ?? 0) - (places.get(b) ?? 0)
    return gap || (a < b ? -1 : 1)
  })
}
function gapsIn(list: readonly Thing[], shared: (id: string) => boolean, stands: (id: string) => boolean): string[][] {
  const gaps: string[][] = [[]]
  for (const { id } of list) {
    if (shared(id)) gaps.push([])
    else if (stands(id)) gaps[gaps.length - 1]?.push(id)
  }
  return gaps
}
export function merged(ours: Canvas, theirs: Canvas, now = Date.now()): Canvas {
  const gone = noTimes()
  for (const [id, when] of Object.entries({ ...ours.gone, ...theirs.gone })) {
    const mine = timeIn(ours.gone, id) ?? 0
    const yours = timeIn(theirs.gone, id) ?? 0
    const buried = Math.max(mine, yours, when)
    if (now - buried >= TOMBSTONE_KEPT) continue
    gone[id] = buried
  }
  const kept = keptIcon(ours.icon ?? null, theirs.icon ?? null)
  const nodes = mergeList(ours.nodes, theirs.nodes, ours, theirs, gone)
  const cards = new Set(nodes.map((node) => node.id))
  const edges = mergeList(ours.edges, theirs.edges, ours, theirs, gone).filter(
    (edge) => cards.has(edge.fromNode) && cards.has(edge.toNode),
  )
  const ink = mergeList(ours.ink, theirs.ink, ours, theirs, gone)
  const held = new Set([...cards, ...edges.map((edge) => edge.id), ...ink.map((one) => one.id)])
  const at = noTimes()
  for (const id of new Set([...Object.keys(ours.at), ...Object.keys(theirs.at)])) {
    if (gone[id] !== undefined && !held.has(id)) continue
    at[id] = Math.max(timeIn(ours.at, id) ?? 0, timeIn(theirs.at, id) ?? 0)
  }
  const moved = noTimes()
  for (const id of new Set([...Object.keys(ours.moved ?? {}), ...Object.keys(theirs.moved ?? {})])) {
    if (!held.has(id)) continue
    moved[id] = Math.max(timeIn(ours.moved ?? {}, id) ?? 0, timeIn(theirs.moved ?? {}, id) ?? 0)
  }
  return {
    nodes,
    edges,
    ink,
    at,
    gone,
    icon: kept,
    iconColor: keptTint(ours, theirs, kept),
    ...(Object.keys(moved).length ? { moved } : {}),
    ...(holdsExtras(ours.extras) || holdsExtras(theirs.extras)
      ? { extras: mergedExtras(ours.extras, theirs.extras) }
      : {}),
  }
}
function keptTint(ours: Canvas, theirs: Canvas, kept: string | null): string | null {
  const mine = (ours.icon ?? null) === kept ? (ours.iconColor ?? null) : null
  const yours = (theirs.icon ?? null) === kept ? (theirs.iconColor ?? null) : null
  return keptIcon(mine, yours)
}
function keptIcon(ours: string | null, theirs: string | null): string | null {
  if (ours === null || ours === theirs) return theirs
  if (theirs === null) return ours
  return ours <= theirs ? ours : theirs
}
export function mergeCanvasFiles(base: string, ours: string, theirs: string, now = Date.now()): string | null {
  if (ours === theirs) return ours
  const [was, mine, yours] = [readCanvas(base), readCanvas(ours), readCanvas(theirs)]
  if (!weighs(mine) && !weighs(yours)) return later(ours, ours.length, theirs, theirs.length)
  if (!weighs(mine)) return theirs
  if (!weighs(yours)) return ours
  const [one, other] = [stampedArrival(was, mine, now), stampedArrival(was, yours, now)]
  const [ourThings, theirThings] = [thingsOf(mine), thingsOf(yours)]
  const undecided = [...one.untimed, ...other.untimed].some(
    (id) =>
      touchedIn(one.canvas, id) !== touchedIn(was, id) &&
      touchedIn(other.canvas, id) !== touchedIn(was, id) &&
      JSON.stringify(ourThings.get(id)) !== JSON.stringify(theirThings.get(id)),
  )
  return undecided ? null : writeCanvas(merged(one.canvas, other.canvas, now))
}
export const weighs = (canvas: Canvas): boolean =>
  holdsExtras(canvas.extras) ||
  canvas.nodes.length > 0 ||
  canvas.ink.length > 0 ||
  Object.keys(canvas.at).length > 0 ||
  Object.keys(canvas.gone).length > 0 ||
  !!canvas.icon
