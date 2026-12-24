import type { Canvas, Thing } from './canvas'
import { equal } from './equal'
import { pagesOf, type Placed, type Placing, placing, sameCorner, samePlaced } from './pages'

export { equal } from './equal'
const UNSAID = { fromEnd: 'none', toEnd: 'arrow' }
const means = (one: Placed, other: Placed) =>
  samePlaced(one, other) ||
  ('fromNode' in one.drawn && equal({ ...UNSAID, ...one.drawn }, { ...UNSAID, ...other.drawn }))
export const LOOK = ['icon', 'iconColor', 'extras'] as const
export interface Touched {
  changed: string[]
  removed: string[]
  shifted: string[]
}
export function changeBetween(before: Canvas, made: Canvas): { after: Canvas; touched: Touched } {
  const touched: Touched = { changed: [], removed: [], shifted: [] }
  const [was, is] = [placing(pagesOf(before)), placing(pagesOf(made))]
  const after = {
    ...made,
    nodes: diff(before.nodes, made.nodes, was, is, touched),
    edges: diff(before.edges, made.edges, was, is, touched),
    ink: diff(before.ink, made.ink, was, is, touched),
  }
  const same =
    Object.values(touched).every((ids: string[]) => !ids.length) &&
    LOOK.every((name) => equal(before[name] ?? null, made[name] ?? null))
  return { after: same ? before : after, touched }
}
function diff<T extends Thing>(before: T[], made: T[], placedWas: Placing, placedIs: Placing, touched: Touched): T[] {
  const found = hunksOf(before, made)
  if (!found.length) return before
  const was = found.flatMap((hunk) => hunk.was)
  const stay = new Set(found.flatMap((hunk) => hunk.is))
  const left = new Map(was.filter((thing) => !stay.has(thing)).map((thing) => [thing.id, thing]))
  const after = [...made]
  const known = [...made]
  const hunks = found.map((hunk) => ({
    was: hunk.was,
    is: hunk.is.map((thing, index) => {
      const old = left.get(thing.id)
      if (!old) return thing
      const [one, other] = [placedWas(old), placedIs(thing)]
      if (!means(one, other)) return thing
      if (sameCorner(one, other)) after[hunk.at + index] = old
      return (known[hunk.at + index] = old)
    }),
  }))
  const is = hunks.flatMap((hunk) => hunk.is)
  if (hunks.length === 1) {
    sorted(was, is, touched)
    return after
  }
  const sides = { was: new Map<T, number>(), is: new Map<T, number>() }
  hunks.forEach((hunk, at) => {
    for (const thing of hunk.was) sides.was.set(thing, at)
    for (const thing of hunk.is) sides.is.set(thing, at)
  })
  if (sorted(was, is, touched, sides)) return after
  const [span] = spanOf(before, known)
  if (span) sorted(span.was, span.is, touched)
  return after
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
