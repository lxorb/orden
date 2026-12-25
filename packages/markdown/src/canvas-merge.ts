import {
  type Canvas,
  type CanvasEdge,
  type CanvasNode,
  endless,
  isPage,
  noTimes,
  readCanvas,
  type Thing,
  timeIn,
  writeCanvas,
} from './canvas'
import { either, holdsExtras, mergedExtras } from './canvas-extras'
import { stamped, stampedArrival, TOMBSTONE_KEPT, touchedIn } from './canvas-stamp'
import { joining, laidOnPages, pagesOf, pagesUnder, type Placed, placing, samePlaced } from './pages'

type Times = Readonly<Record<string, number>>
const byId = <T extends Thing>(things: readonly Placed<T>[]): Map<string, Placed<T>> =>
  new Map(things.map((thing) => [thing.id, thing]))
const asked = (times: Times = {}) => {
  return (id: string): number => timeIn(times, id) ?? 0
}
interface Side<T extends Thing> {
  readonly held: ReadonlyMap<string, Placed<T>>
  readonly at: (id: string) => number
  readonly moved: (id: string) => number
}
const sideOf = <T extends Thing>(things: readonly Placed<T>[], { at, moved }: Canvas): Side<T> => ({
  held: byId(things),
  at: asked(at),
  moved: asked(moved),
})
function later<T extends Thing>(ours: Placed<T>, ourTime: number, theirs: Placed<T>, theirTime: number): Placed<T> {
  if (ourTime !== theirTime) return ourTime > theirTime ? ours : theirs
  return samePlaced(ours, theirs) || either(ours.drawn, theirs.drawn) === ours.drawn ? ours : theirs
}
function mergeList<T extends Thing>(ours: Side<T>, theirs: Side<T>, stays: (id: string, at: number) => boolean) {
  const latest = (of: 'at' | 'moved', id: string) => Math.max(ours[of](id), theirs[of](id))
  const touched = (id: string) => latest('moved', id) || latest('at', id)
  const shared = (id: string) => ours.held.has(id) && theirs.held.has(id) && ours.moved(id) === theirs.moved(id)
  const anchors = settled(ours, theirs, shared)
  const [left, right] = [gapsIn(ours, theirs, shared), gapsIn(theirs, ours, shared)]
  const order = anchors.concat('').flatMap((anchor, gap) => {
    const [mine = [], yours = []] = [left[gap], right[gap]]
    const out: string[] = []
    let [i, j] = [0, 0]
    while (i < mine.length || j < yours.length) {
      const [one, other] = [mine[i], yours[j]]
      const first =
        one !== undefined && (other === undefined || (touched(one) - touched(other) || (one < other ? -1 : 1)) < 0)
      out.push((first ? one : other) ?? '')
      if (first) i++
      else j++
    }
    return [...out, anchor]
  })
  return order.flatMap((id): Placed<T>[] => {
    const [one, other] = [ours.held.get(id), theirs.held.get(id)]
    const kept = one && other ? later(one, ours.at(id), other, theirs.at(id)) : (one ?? other)
    return kept && stays(id, latest('at', id)) ? [kept] : []
  })
}
function settled(ours: Side<Thing>, theirs: Side<Thing>, shared: (id: string) => boolean): string[] {
  const [one, other] = [ours, theirs].map(({ held }) => [...held.keys()].filter(shared)) as [string[], string[]]
  if (one.every((id, index) => id === other[index])) return one
  const places = new Map(one.map((id, index) => [id, index]))
  other.forEach((id, index) => {
    const seen = places.get(id) ?? index
    const newer = theirs.at(id) - ours.at(id)
    places.set(id, newer > 0 ? index : newer < 0 ? seen : Math.min(seen, index))
  })
  return one.sort((a, b) => (places.get(a) ?? 0) - (places.get(b) ?? 0) || (a < b ? -1 : 1))
}
function gapsIn(side: Side<Thing>, other: Side<Thing>, shared: (id: string) => boolean): string[][] {
  const gaps: string[][] = [[]]
  for (const id of side.held.keys()) {
    if (shared(id)) gaps.push([])
    else if (!other.held.has(id) || side.moved(id) >= other.moved(id)) gaps.at(-1)?.push(id)
  }
  return gaps
}
function latest(
  ours: Times = {},
  theirs: Times = {},
  kept: (id: string, when: number) => boolean,
): Record<string, number> {
  const out = noTimes()
  for (const id of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
    const when = Math.max(asked(ours)(id), asked(theirs)(id))
    if (kept(id, when)) out[id] = when
  }
  return out
}
function tallest(...sides: readonly Canvas[]): (node: CanvasNode) => CanvasNode {
  const tall = new Map<string, number>()
  for (const page of sides.flatMap(pagesOf)) {
    if (endless(page.paper)) tall.set(page.id, Math.max(page.height, tall.get(page.id) ?? 0))
  }
  return (node) => {
    const height = isPage(node) && endless(node.paper) ? tall.get(node.id) : undefined
    return height === undefined || height === node.height ? node : { ...node, height }
  }
}
export function merged(ours: Canvas, theirs: Canvas, now = Date.now()): Canvas {
  const gone = latest(ours.gone, theirs.gone, (_, when) => now - when < TOMBSTONE_KEPT)
  const buried = asked(gone)
  const [mine, yours] = [placing(pagesOf(ours)), placing(pagesOf(theirs))]
  const together = <T extends Thing>(one: readonly T[], other: readonly T[], wanted?: ReadonlySet<string>) =>
    mergeList(
      sideOf(one.map(mine), ours),
      sideOf(other.map(yours), theirs),
      (id, at) => gone[id] === undefined || buried(id) < at || !!wanted?.has(id),
    )
  const inked = together(ours.ink, theirs.ink)
  const tall = tallest(ours, theirs)
  const cardsOf = (wanted?: ReadonlySet<string>) => together(ours.nodes.map(tall), theirs.nodes.map(tall), wanted)
  const kept = cardsOf()
  const written = pagesUnder([...kept, ...inked])
  const there = new Set(kept.map((one) => one.id))
  const { nodes, ink } = laidOnPages([...written].every((id) => there.has(id)) ? kept : cardsOf(written), inked)
  const edges = joining(
    together(ours.edges, theirs.edges).map((edge) => edge.drawn),
    new Set(nodes.map((node) => node.id)),
  )
  const held = new Set([...nodes, ...edges, ...ink].map((one) => one.id))
  const at = latest(ours.at, theirs.at, (id) => gone[id] === undefined || held.has(id))
  for (const id of written) if (gone[id] !== undefined && buried(id) >= (at[id] ?? 0)) at[id] = buried(id) + 1
  const moved = latest(ours.moved, theirs.moved, (id) => held.has(id))
  const icon = first([ours.icon, theirs.icon])
  const tints = [ours, theirs].map((one) => ((one.icon ?? null) === icon ? one.iconColor : null))
  return {
    nodes,
    edges,
    ink,
    at,
    gone,
    icon,
    iconColor: first(tints),
    ...(Object.keys(moved).length ? { moved } : {}),
    ...(holdsExtras(ours.extras) || holdsExtras(theirs.extras)
      ? { extras: mergedExtras(ours.extras, theirs.extras) }
      : {}),
  }
}
const first = (said: readonly (string | null | undefined)[]): string | null =>
  said.filter((one) => typeof one === 'string').sort()[0] ?? null
const thingsOf = (canvas: Canvas) =>
  byId<Thing>([...canvas.nodes, ...canvas.edges, ...canvas.ink].map(placing(pagesOf(canvas))))
function same(one?: Placed, other?: Placed): boolean {
  return one && other ? samePlaced(one, other) : one === other
}
type Words = (base: string, ours: string, theirs: string) => string
const SAID = ['text', 'label'] as const
type Spoken = CanvasNode | CanvasEdge
const kindOf = (thing: Spoken) => ('type' in thing ? thing.type : 'edge')
const saidBy = (thing: Spoken, key: (typeof SAID)[number]): string =>
  (thing as Partial<Record<typeof key, string>>)[key] ?? ''
function speaking(was: Canvas, ours: Canvas, theirs: Canvas, words: Words): (canvas: Canvas) => Canvas {
  const sides = [was, ours, theirs].map(
    (side) => new Map<string, Spoken>([...side.nodes, ...side.edges].map((one) => [one.id, one])),
  )
  const since = (side: Canvas, id: string) => (touchedIn(side, id) ?? 0) > (touchedIn(was, id) ?? 0)
  const said = <T extends Spoken>(thing: T): T => {
    const [base, mine, yours] = sides.map((side) => side.get(thing.id))
    if (!mine || !yours || kindOf(mine) !== kindOf(yours)) return thing
    if (base && (kindOf(mine) !== kindOf(base) || !since(ours, thing.id) || !since(theirs, thing.id))) return thing
    const both = SAID.map((key) => {
      const [one = '', other = ''] = [saidBy(mine, key), saidBy(yours, key)].sort()
      return [key, words(base ? saidBy(base, key) : '', one, other)] as const
    })
    const changed = both.filter(([key, now]) => now !== saidBy(thing, key))
    return changed.length ? { ...thing, ...Object.fromEntries(changed) } : thing
  }
  return (canvas) => ({ ...canvas, nodes: canvas.nodes.map(said), edges: canvas.edges.map(said) })
}
export function mergedOver(was: Canvas, ours: Canvas, theirs: Canvas, words: Words, now = Date.now()): Canvas {
  const both = merged(ours, theirs, now)
  return stamped(both, speaking(was, ours, theirs, words)(both), now)
}
export function mergeCanvasFiles(
  base: string,
  ours: string,
  theirs: string,
  words: Words,
  now = Date.now(),
): string | null {
  if (ours === theirs) return ours
  const [was, mine, yours] = [readCanvas(base), readCanvas(ours), readCanvas(theirs)]
  if (!weighs(mine) && !weighs(yours)) {
    if (ours.length !== theirs.length) return ours.length > theirs.length ? ours : theirs
    return either(ours, theirs)
  }
  if (!weighs(mine)) return theirs
  if (!weighs(yours)) return ours
  const [one, other] = [stampedArrival(was, mine, now), stampedArrival(was, yours, now)]
  const speak = speaking(was, one.canvas, other.canvas, words)
  const [ourThings, theirThings] = [thingsOf(speak(mine)), thingsOf(speak(yours))]
  const undecided = [...one.untimed, ...other.untimed].some(
    (id) =>
      touchedIn(one.canvas, id) !== touchedIn(was, id) &&
      touchedIn(other.canvas, id) !== touchedIn(was, id) &&
      !same(ourThings.get(id), theirThings.get(id)),
  )
  return undecided ? null : writeCanvas(mergedOver(was, one.canvas, other.canvas, words, now))
}
export const weighs = (canvas: Canvas): boolean =>
  holdsExtras(canvas.extras) ||
  canvas.nodes.length > 0 ||
  canvas.ink.length > 0 ||
  Object.keys(canvas.at).length > 0 ||
  Object.keys(canvas.gone).length > 0 ||
  !!canvas.icon
