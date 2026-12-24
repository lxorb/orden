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
  const was = new Map(found.flatMap((hunk) => hunk.was.map((thing) => [thing.id, thing])))
  const is = new Set(found.flatMap((hunk) => hunk.is.map((thing) => thing.id)))
  const after = [...made]
  for (const hunk of found) {
    for (const [index, thing] of hunk.is.entries()) {
      const old = was.get(thing.id)
      if (old === thing) continue
      const [one, other] = [old && placedWas(old), placedIs(thing)]
      if (!one || !means(one, other)) touched.changed.push(thing.id)
      else if (sameCorner(one, other)) after[hunk.at + index] = one.drawn
    }
  }
  for (const id of was.keys()) if (!is.has(id)) touched.removed.push(id)
  const idsOf = (things: readonly T[], held: { has(id: string): boolean }) =>
    things.flatMap(({ id }) => (held.has(id) ? [id] : []))
  if (found.every((hunk) => equal(idsOf(hunk.was, is), idsOf(hunk.is, was)))) return after
  const places = new Map(before.map((thing, at) => [thing.id, at]))
  const both = made.flatMap(({ id }) => places.get(id) ?? [])
  const stayed = standing(both, (one, other) => one < other)
  for (const [index, at] of both.entries()) {
    const moved = stayed.has(index) ? undefined : before[at]
    if (moved) touched.shifted.push(moved.id)
  }
  return after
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
export function standing<T>(items: readonly T[], before: (one: T, other: T) => boolean): Set<number> {
  const starts: number[] = []
  const next: number[] = []
  for (let index = items.length - 1; index >= 0; index--) {
    const item = items[index]
    if (item === undefined) continue
    let low = 0
    let high = starts.length
    while (low < high) {
      const middle = (low + high) >> 1
      const start = items[starts[middle] ?? 0]
      if (start !== undefined && before(item, start)) low = middle + 1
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
