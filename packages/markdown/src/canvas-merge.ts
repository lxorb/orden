import {
  type Canvas,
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
import { stampedArrival, TOMBSTONE_KEPT, touchedIn } from './canvas-stamp'
import { laidOnPages, pagesOf, type Placed, placing, samePlaced } from './pages'

const byId = <T extends Thing>(things: readonly Placed<T>[]): Map<string, Placed<T>> =>
  new Map(things.map((thing) => [thing.id, thing]))
const timeOf = (canvas: Canvas, id: string): number => timeIn(canvas.at, id) ?? 0
function later<T extends Thing>(ours: Placed<T>, ourTime: number, theirs: Placed<T>, theirTime: number): Placed<T> {
  if (ourTime !== theirTime) return ourTime > theirTime ? ours : theirs
  return samePlaced(ours, theirs) || either(ours.drawn, theirs.drawn) === ours.drawn ? ours : theirs
}
function mergeList<T extends Thing>(
  ours: readonly Placed<T>[],
  theirs: readonly Placed<T>[],
  ourCanvas: Canvas,
  theirCanvas: Canvas,
  gone: Record<string, number>,
  wanted: ReadonlySet<string> = new Set(),
): Placed<T>[] {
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
  const out: Placed<T>[] = []
  const keep = (id: string) => {
    const buried = gone[id]
    const ourTime = timeOf(ourCanvas, id)
    const theirTime = timeOf(theirCanvas, id)
    if (buried !== undefined && buried >= Math.max(ourTime, theirTime) && !wanted.has(id)) return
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
  ours: readonly Placed[],
  theirs: readonly Placed[],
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
function gapsIn(list: readonly Placed[], shared: (id: string) => boolean, stands: (id: string) => boolean): string[][] {
  const gaps: string[][] = [[]]
  for (const { id } of list) {
    if (shared(id)) gaps.push([])
    else if (stands(id)) gaps[gaps.length - 1]?.push(id)
  }
  return gaps
}
function tallest(...sides: readonly Canvas[]): (node: Placed<CanvasNode>) => Placed<CanvasNode> {
  const tall = new Map<string, number>()
  for (const page of sides.flatMap(pagesOf)) {
    if (endless(page.paper)) tall.set(page.id, Math.max(page.height, tall.get(page.id) ?? 0))
  }
  return (node) => {
    const page = node.drawn
    if (!isPage(page) || !endless(page.paper)) return node
    const height = tall.get(page.id) ?? page.height
    return height === page.height ? node : { ...node, drawn: { ...page, height } }
  }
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
  const icon = keptIcon(ours.icon ?? null, theirs.icon ?? null)
  const [mine, yours] = [placing(pagesOf(ours)), placing(pagesOf(theirs))]
  const together = <T extends Thing>(one: readonly T[], other: readonly T[], wanted?: ReadonlySet<string>) =>
    mergeList(one.map(mine), other.map(yours), ours, theirs, gone, wanted)
  const inked = together(ours.ink, theirs.ink)
  const kept = together(ours.nodes, theirs.nodes)
  const written = new Set([...kept, ...inked].flatMap(({ id, page }) => (page && page.id !== id ? [page.id] : [])))
  const there = new Set(kept.map((one) => one.id))
  const whole = [...written].every((id) => there.has(id)) ? kept : together(ours.nodes, theirs.nodes, written)
  const { nodes, ink } = laidOnPages(whole.map(tallest(ours, theirs)), inked)
  const cards = new Set(nodes.map((node) => node.id))
  const edges = together(ours.edges, theirs.edges)
    .map((edge) => edge.drawn)
    .filter((edge) => cards.has(edge.fromNode) && cards.has(edge.toNode))
  const held = new Set([...cards, ...edges.map((edge) => edge.id), ...ink.map((one) => one.id)])
  const at = noTimes()
  for (const id of new Set([...Object.keys(ours.at), ...Object.keys(theirs.at)])) {
    if (gone[id] !== undefined && !held.has(id)) continue
    at[id] = Math.max(timeIn(ours.at, id) ?? 0, timeIn(theirs.at, id) ?? 0)
  }
  for (const id of written) {
    const buried = gone[id]
    if (buried !== undefined && buried >= (at[id] ?? 0)) at[id] = buried + 1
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
    icon,
    iconColor: keptTint(ours, theirs, icon),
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
const thingsOf = (canvas: Canvas) =>
  byId<Thing>([...canvas.nodes, ...canvas.edges, ...canvas.ink].map(placing(pagesOf(canvas))))
function same(one?: Placed, other?: Placed): boolean {
  return one && other ? samePlaced(one, other) : one === other
}
export function mergeCanvasFiles(base: string, ours: string, theirs: string, now = Date.now()): string | null {
  if (ours === theirs) return ours
  const [was, mine, yours] = [readCanvas(base), readCanvas(ours), readCanvas(theirs)]
  if (!weighs(mine) && !weighs(yours)) {
    if (ours.length !== theirs.length) return ours.length > theirs.length ? ours : theirs
    return either(ours, theirs)
  }
  if (!weighs(mine)) return theirs
  if (!weighs(yours)) return ours
  const [one, other] = [stampedArrival(was, mine, now), stampedArrival(was, yours, now)]
  const [ourThings, theirThings] = [thingsOf(mine), thingsOf(yours)]
  const undecided = [...one.untimed, ...other.untimed].some(
    (id) =>
      touchedIn(one.canvas, id) !== touchedIn(was, id) &&
      touchedIn(other.canvas, id) !== touchedIn(was, id) &&
      !same(ourThings.get(id), theirThings.get(id)),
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
