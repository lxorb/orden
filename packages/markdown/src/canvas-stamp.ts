import { type Canvas, noTimes, timeIn } from './canvas'
import { changeBetween, type Touched } from './canvas-diff'

export const TOMBSTONE_KEPT = 90 * 24 * 60 * 60 * 1000
const exact = new WeakSet<Record<string, number>>()
const onward = (now: number, was = 0, gone = 0): number => Math.max(now, was + 1, gone + 1)
export function stamped(before: Canvas, made: Canvas, now: number): Canvas {
  const { after, touched } = changeBetween(before, made)
  if (after === before) return before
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
const touchedIn = (canvas: Canvas, id: string) => timeIn(canvas.at, id) ?? timeIn(canvas.gone, id)
type Times = Record<string, number>
export interface Since {
  readonly ours: Canvas
  readonly theirs: Canvas
  readonly both: ReadonlySet<string>
  readonly undated: ReadonlySet<string>
}
export type Texts = readonly [Canvas, ...Canvas[]]
const wordsIn = (thing: object): string[] => JSON.stringify(thing).split(/[\s",:{}[\]]+/)
function lacking(words: readonly string[], other: readonly string[]): number {
  const there = new Set(other)
  return words.filter((word) => !there.has(word)).length
}
function apart(one: Canvas, other: Canvas): number {
  const { changed, removed } = changeBetween(one, other).touched
  if (!changed.length) return removed.length
  const [was, is] = [one, other].map(
    ({ nodes, edges, ink }) => new Map([...nodes, ...edges, ...ink].map((thing) => [thing.id, thing])),
  )
  return changed.reduce((far, id) => {
    const [before, after] = [was?.get(id), is?.get(id)]
    if (!before || !after) return far + 1
    const [mine, theirs] = [wordsIn(before), wordsIn(after)]
    const differ = lacking(mine, theirs) + lacking(theirs, mine)
    return far + differ / (1 + differ)
  }, removed.length)
}
function nearest(held: Texts, arrived: Canvas): Canvas {
  const { after } = changeBetween(held[0], arrived)
  const far = held.map((base) => ({ base, by: apart(base, after) }))
  return far.reduce((least, one) => (one.by < least.by ? one : least)).base
}
export function begunFrom(held: Texts, arrived: Canvas): Canvas {
  const timesOf = ({ at, gone }: Canvas) => [...Object.entries(at), ...Object.entries(gone)]
  const knows = (one: Canvas) => {
    const times = timesOf(one)
    return times.length > 0 && times.every(([id, when]) => (touchedIn(arrived, id) ?? 0) >= when)
  }
  return held.find(knows) ?? nearest(held, arrived)
}
export function changedSince(was: Canvas, ours: Canvas, theirs: Canvas, now: number): Since {
  const known = new Set([...was.nodes, ...was.edges, ...was.ink].map(({ id }) => id))
  const undated = new Set<string>()
  const sideOf = (canvas: Canvas) => {
    const { changed, removed, shifted } = changeBetween(was, canvas).touched
    return { canvas, changed, removed, shifted, touched: new Set([...changed, ...removed]) }
  }
  type Side = ReturnType<typeof sideOf>
  const dated = ({ canvas, changed, removed, shifted }: Side, other: Side): Canvas => {
    const [at, gone, away] = [noTimes(), Object.assign(noTimes(), canvas.gone), new Set(removed)]
    for (const [id, when] of Object.entries(canvas.at)) if (!away.has(id)) at[id] = when
    const date = (times: Times, id: string, unsaid: number, least: number) => {
      const told = (['at', 'gone'] as const).some((name) => timeIn(canvas[name], id) !== timeIn(was[name], id))
      if (!told) undated.add(id)
      const alone = known.has(id) && !other.touched.has(id)
      const beaten = alone ? Math.max(touchedIn(other.canvas, id) ?? 0, least) : 0
      times[id] = onward(told ? (timeIn(times, id) ?? unsaid) : now, touchedIn(was, id), beaten)
    }
    for (const id of changed) date(at, id, now, 0)
    for (const id of removed) date(gone, id, 0, now - TOMBSTONE_KEPT)
    if (!shifted.length) return { ...canvas, at, gone }
    const [moved, before] = [Object.assign(noTimes(), canvas.moved), was.moved ?? {}]
    const beaten = other.shifted.length ? {} : (other.canvas.moved ?? {})
    const told = Object.keys(moved).filter((id) => moved[id] !== timeIn(before, id))
    for (const id of told.length ? told : shifted) {
      moved[id] = onward(told.length ? (moved[id] ?? now) : now, timeIn(before, id), timeIn(beaten, id))
    }
    return { ...canvas, at, gone, moved }
  }
  const [mine, yours] = [sideOf(ours), sideOf(theirs)]
  const both = new Set([...mine.touched].filter((id) => yours.touched.has(id)))
  return { ours: dated(mine, yours), theirs: dated(yours, mine), both, undated }
}
