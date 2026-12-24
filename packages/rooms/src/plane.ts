import {
  type Canvas,
  type CanvasEdge,
  type CanvasNode,
  edgeOf,
  type InkStroke,
  isPage,
  nodeOf,
  packed,
  type PageNode,
  strokeOf,
  type Thing,
} from '@orden/markdown/canvas'
import { extrasRead, extrasText, holdsExtras } from '@orden/markdown/canvas-extras'
import { type Hunk, hunksOf, standing } from '@orden/markdown/canvas-diff'
import { pagesOf } from '@orden/markdown/pages'
import * as Y from 'yjs'
import { fold } from './fold'
import { columnFrom, cornerOf, cornersIn, ON, pinned, placeWritten, standsAt } from './on-page'

const PLANE = 'canvas'
const BURIED = 'gone'
const TAKEN = 'taken'
export const EXTRAS = 'extras'
const HELD = 'held'
type ThingKind = 'node' | 'edge' | 'ink'
const KIND = 'kind'
const AT = 'at'
const Z = 'z'
const MOVED = 'moved'
const ADDED: readonly string[] = [KIND, AT, Z, MOVED, ON]
export const planeOf = (doc: Y.Doc): Y.Map<Y.Map<unknown>> => doc.getMap(PLANE)
export const buriedOf = (doc: Y.Doc): Y.Map<number> => doc.getMap(BURIED)
export type Fields = Record<string, unknown>
export const takenOf = (doc: Y.Doc): Y.Map<Fields> => doc.getMap(TAKEN)
const deletions = new WeakMap<Y.Doc, Map<string, Fields>>()
export function deletedHere(doc: Y.Doc): Map<string, Fields> {
  const held = deletions.get(doc) ?? new Map<string, Fields>()
  deletions.set(doc, held)
  return held
}
export const rootsOf = (doc: Y.Doc): Y.Map<unknown>[] =>
  [PLANE, BURIED, TAKEN, EXTRAS].map((name) => doc.getMap<unknown>(name))
function putExtras(doc: Y.Doc, canvas: Canvas) {
  const held = doc.getMap<string>(EXTRAS)
  const text = holdsExtras(canvas.extras) ? extrasText(canvas.extras) : null
  if (text === null) {
    if (held.has(HELD)) held.delete(HELD)
  } else if (held.get(HELD) !== text) {
    held.set(HELD, text)
  }
}
export function seedExtras(doc: Y.Doc, canvas: Canvas) {
  if (holdsExtras(canvas.extras)) putExtras(doc, canvas)
}
const isInk = (thing: Thing): thing is InkStroke => 'points' in thing
const isEdge = (thing: Thing): thing is CanvasEdge => 'fromNode' in thing
const kindOf = (thing: Thing): ThingKind => (isInk(thing) ? 'ink' : isEdge(thing) ? 'edge' : 'node')
function fieldsOf(thing: Thing): Record<string, unknown> {
  if (!isInk(thing)) return { ...thing }
  const fields: Record<string, unknown> = { ...thing, points: packed(thing) }
  delete fields.unit
  return fields
}
function same(one: unknown, other: unknown): boolean {
  if (one === other) return true
  if (!Array.isArray(one) || !Array.isArray(other)) return false
  return one.length === other.length && one.every((value, at) => value === other[at])
}
const moves = (held: Y.Map<unknown>, place: ReturnType<typeof placeWritten>): boolean =>
  place.some(([key, value]) => (key !== ON || held.has(ON)) && !same(held.get(key), value))
function put(
  plane: Y.Map<Y.Map<unknown>>,
  thing: Thing,
  at: number,
  { z, corner }: { z?: number; corner?: ReturnType<ReturnType<typeof cornersIn>> } = {},
): boolean {
  const fields = fieldsOf(thing)
  const place = corner ? placeWritten(fields, corner) : []
  const held = plane.get(thing.id)
  if (!held) {
    const made = new Y.Map<unknown>()
    for (const [key, value] of Object.entries(fields)) made.set(key, shared(key, value))
    for (const [key, value] of place) made.set(key, value)
    made.set(KIND, kindOf(thing))
    made.set(AT, at)
    if (z !== undefined) made.set(Z, z)
    plane.set(thing.id, made)
    return true
  }
  if (moves(held, place)) {
    for (const [key, value] of place) held.set(key, value)
  }
  for (const [key, value] of Object.entries(fields)) {
    const current = held.get(key)
    if (key === WORDS && typeof value === 'string' && current instanceof Y.Text) {
      rewrite(current, value)
      continue
    }
    if (!same(current, value)) held.set(key, shared(key, value))
  }
  for (const key of [...held.keys()]) {
    if (ADDED.includes(key) || key in fields) continue
    held.delete(key)
  }
  if (held.get(AT) !== at) held.set(AT, at)
  return false
}
const WORDS = 'text'
const shared = (key: string, value: unknown): unknown =>
  key === WORDS && typeof value === 'string' ? new Y.Text(value) : value
function rewrite(text: Y.Text, wanted: string) {
  const change = fold(text.toJSON(), wanted)
  if (!change) return
  if (change.to > change.from) text.delete(change.from, change.to - change.from)
  if (change.insert) text.insert(change.from, change.insert)
}
interface Placing {
  id: string
  z: number
  record: Y.Map<unknown>
}
const under = (one: Placing, other: Placing): boolean => (one.z !== other.z ? one.z < other.z : one.id < other.id)
function slotted(
  plane: Y.Map<Y.Map<unknown>>,
  after: readonly Thing[],
  hunk: Hunk<Thing>,
  fresh: ReadonlySet<string>,
): boolean {
  const near = (thing: Thing | undefined): Placing | null | undefined => {
    if (!thing) return undefined
    const record = plane.get(thing.id)
    return record ? { id: thing.id, z: placeOf(record), record } : null
  }
  const floor = near(after[hunk.at - 1])
  if (floor === null) return false
  let low = floor
  let run: Placing[] = []
  const settle = (high: Placing | undefined): boolean => {
    if (low && high && !under(low, high)) return false
    if (run.length && !between(run, low?.z, high?.z)) return false
    run = []
    low = high
    return true
  }
  for (const thing of hunk.is) {
    const record = plane.get(thing.id)
    if (!record) return false
    const place = { id: thing.id, z: placeOf(record), record }
    if (fresh.has(thing.id)) run.push(place)
    else if (!settle(place)) return false
  }
  const ceiling = near(after[hunk.at + hunk.is.length])
  return ceiling !== null && settle(ceiling)
}
function restack(
  plane: Y.Map<Y.Map<unknown>>,
  after: readonly Thing[],
  hunks: readonly Hunk<Thing>[],
  fresh: ReadonlySet<string>,
) {
  const first = hunks[0]
  const last = hunks[hunks.length - 1]
  if (!first || !last) return
  if (hunks.every((hunk) => slotted(plane, after, hunk, fresh))) return
  const head = first.at
  const end = last.at + last.is.length
  const middle = after.slice(head, end)
  if (!middle.length) return
  const placed = (thing: Thing | undefined): Placing[] => {
    const record = thing && plane.get(thing.id)
    return thing && record ? [{ id: thing.id, z: placeOf(record), record }] : []
  }
  const [floor] = placed(after[head - 1])
  const [ceiling] = placed(after[end])
  const places = middle.flatMap(placed)
  const inside = places.filter(
    (place) => !fresh.has(place.id) && (!floor || under(floor, place)) && (!ceiling || under(place, ceiling)),
  )
  const kept = standing(inside, under)
  if (kept.size === places.length) return
  const stays = new Set(inside.filter((_, index) => kept.has(index)))
  let low = floor?.z
  let waiting: Placing[] = []
  for (const place of places) {
    if (!stays.has(place)) {
      waiting.push(place)
    } else if (between(waiting, low, place.z)) {
      waiting = []
      low = place.z
    } else {
      waiting.push(place)
    }
  }
  for (const thing of after.slice(end)) {
    const [place] = placed(thing)
    if (!place) continue
    if (between(waiting, low, place.z)) return
    waiting.push(place)
  }
  between(waiting, low, undefined)
}
function between(waiting: readonly Placing[], low?: number, high?: number): boolean {
  const count = waiting.length
  if (!count) return true
  const at = (one: number) => {
    if (low !== undefined && high !== undefined) {
      return low + ((high - low) * (one + 1)) / (count + 1)
    }
    if (low !== undefined) return low + one + 1
    return (high ?? count) - (count - one)
  }
  if (low !== undefined && high !== undefined) {
    let last = low
    for (let one = 0; one < count; one++) {
      const z = at(one)
      if (z <= last || z >= high) return false
      last = z
    }
  }
  waiting.forEach((place, one) => {
    place.z = at(one)
    place.record.set(Z, place.z)
  })
  return true
}
function things(canvas: Canvas): Map<string, Thing> {
  const out = new Map<string, Thing>()
  for (const thing of [...canvas.nodes, ...canvas.edges, ...canvas.ink]) out.set(thing.id, thing)
  return out
}
export function seedPlane(doc: Y.Doc, canvas: Canvas) {
  const plane = planeOf(doc)
  const buried = buriedOf(doc)
  let place = 0
  for (const thing of [...canvas.nodes, ...canvas.edges, ...canvas.ink]) {
    put(plane, thing, canvas.at[thing.id] ?? 0, { z: place++ })
  }
  for (const [id, when] of Object.entries(canvas.gone)) buried.set(id, when)
}
function putBack(doc: Y.Doc, canvas: Canvas) {
  const [plane, taken] = [planeOf(doc), takenOf(doc)]
  if (!taken.size) return
  for (const { id } of pagesOf(canvas)) {
    const was = taken.get(id)
    if (!was || plane.has(id)) continue
    const record = new Y.Map(Object.entries(was))
    record.set(AT, canvas.at[id] ?? 0)
    plane.set(id, record)
  }
}
function onChangedPages(
  plane: Y.Map<Y.Map<unknown>>,
  after: Canvas,
  was: ReadonlyMap<string, Thing>,
  is: ReadonlyMap<string, Thing>,
): Thing[] {
  const moving = new Set<string>()
  for (const page of pagesOf(after)) {
    const record = is.has(page.id) ? plane.get(page.id) : undefined
    if (record && !standsAt(record, page)) moving.add(page.id)
  }
  const going = new Set([...was].flatMap(([id, thing]) => ('paper' in thing && !is.has(id) ? [id] : [])))
  if (!moving.size && !going.size) return []
  const cornerIn = cornersIn(after)
  return [...after.nodes, ...after.ink].filter((thing) => {
    const record = plane.get(thing.id)
    return record && (moving.has(cornerIn(thing)?.page ?? '') || going.has(cornerOf(record)?.page ?? ''))
  })
}
function changesIn(before: Canvas, after: Canvas) {
  const nodes = hunksOf(before.nodes, after.nodes)
  const edges = hunksOf(before.edges, after.edges)
  const ink = hunksOf(before.ink, after.ink)
  const was = new Map<string, Thing>()
  const is = new Map<string, Thing>()
  for (const hunk of [...nodes, ...edges, ...ink]) {
    for (const thing of hunk.was) was.set(thing.id, thing)
    for (const thing of hunk.is) is.set(thing.id, thing)
  }
  return { nodes, edges, ink, was, is }
}
export const PINS = 'pins'
export function stepPlane(doc: Y.Doc, before: Canvas, after: Canvas, origin: unknown) {
  doc.transact(() => pinPlane(doc, before, after), PINS)
  doc.transact(() => pushPlane(doc, before, after), origin)
}
function pinPlane(doc: Y.Doc, before: Canvas, after: Canvas) {
  const plane = planeOf(doc)
  const { was, is } = changesIn(before, after)
  const [cornerWas, cornerIs] = [cornersIn(before), cornersIn(after)]
  const next = new Map([...is, ...onChangedPages(plane, after, was, is).map((one): [string, Thing] => [one.id, one])])
  const stood = new Map(was)
  if (next.size > is.size)
    for (const one of [...before.nodes, ...before.ink]) if (next.has(one.id)) stood.set(one.id, one)
  for (const [id, thing] of stood) {
    const [record, then] = [plane.get(id), next.get(id)]
    const [corner, to] = [cornerWas(thing), then && cornerIs(then)]
    if (!record || !then || !to || !moves(record, placeWritten(fieldsOf(then), to))) continue
    const on = pinned(record, fieldsOf(thing), corner)
    if (on) record.set(ON, on)
  }
}
export function pushPlane(doc: Y.Doc, before: Canvas, after: Canvas) {
  const plane = planeOf(doc)
  const buried = buriedOf(doc)
  const taken = takenOf(doc)
  putBack(doc, before)
  const { nodes, edges, ink, was, is } = changesIn(before, after)
  const [cornerWas, cornerIn] = [cornersIn(before), cornersIn(after)]
  const others = onChangedPages(plane, after, was, is)
  const fresh = new Set<string>()
  for (const [id, thing] of is) {
    if (was.get(id) === thing && plane.has(id)) continue
    if (put(plane, thing, after.at[id] ?? 0, { corner: cornerIn(thing) })) fresh.add(id)
  }
  for (const thing of others) {
    if (is.get(thing.id) === was.get(thing.id)) put(plane, thing, after.at[thing.id] ?? 0, { corner: cornerIn(thing) })
  }
  for (const [id, thing] of was) {
    if (is.has(id)) continue
    const record = plane.get(id)
    if (!record) continue
    const [fields, on] = [record.toJSON(), pinned(record, fieldsOf(thing), cornerWas(thing))]
    deletedHere(doc).set(id, on ? { ...fields, [ON]: on } : fields)
    if ('paper' in thing) taken.set(id, fields)
    plane.delete(id)
  }
  restack(plane, after.nodes, nodes, fresh)
  restack(plane, after.edges, edges, fresh)
  restack(plane, after.ink, ink, fresh)
  if (after.moved !== before.moved) {
    for (const [id, when] of Object.entries(after.moved ?? {})) {
      const record = plane.get(id)
      if (record && record.get(MOVED) !== when) record.set(MOVED, when)
    }
  }
  for (const [id, when] of Object.entries(after.gone)) {
    if (!plane.has(id) && buried.get(id) !== when) buried.set(id, when)
  }
  if (after.extras !== before.extras) {
    const was = holdsExtras(before.extras) ? extrasText(before.extras) : null
    const is = holdsExtras(after.extras) ? extrasText(after.extras) : null
    if (was !== is) putExtras(doc, after)
  }
  for (const marks of [buried, taken]) for (const id of [...marks.keys()]) if (plane.has(id)) marks.delete(id)
}
function read(record: Y.Map<unknown>, nodes: ReadonlySet<string>): Thing | null {
  const fields = record.toJSON()
  switch (fields[KIND]) {
    case 'ink':
      return strokeOf({ ...fields, points: Array.isArray(fields.points) ? fields.points : [] })
    case 'edge':
      return edgeOf(fields, nodes)
    case 'node':
      return nodeOf(fields)
    default:
      return null
  }
}
function placeOf(record: Y.Map<unknown>): number {
  const z = record.get(Z)
  return typeof z === 'number' ? z : Number.MAX_SAFE_INTEGER
}
interface Placed<T extends Thing> {
  thing: T
  z: number
  id: string
}
const stacked = <T extends Thing>(a: Placed<T>, b: Placed<T>): number =>
  a.z !== b.z ? a.z - b.z : a.id < b.id ? -1 : 1
const NO_NODES: ReadonlySet<string> = new Set<string>()
function extrasOf(doc: Y.Doc, previous?: Canvas) {
  const text = doc.getMap<string>(EXTRAS).get(HELD)
  const mine = previous?.extras
  return text !== undefined && holdsExtras(mine) && extrasText(mine) === text ? mine : extrasRead(text)
}
function goneIn(doc: Y.Doc, ids: Iterable<string>): Record<string, number> {
  const [plane, buried] = [planeOf(doc), buriedOf(doc)]
  const out: Record<string, number> = {}
  for (const id of ids) {
    const when = buried.get(id)
    if (typeof when === 'number' && !plane.has(id)) out[id] = when
  }
  return out
}
function asStored(plane: Y.Map<Y.Map<unknown>>, pages: readonly PageNode[]): PageNode[] {
  return pages.map((page) => {
    const record = plane.get(page.id)
    if (!record || standsAt(record, page)) return page
    const [x, y] = [record.get('x'), record.get('y')]
    return typeof x === 'number' && typeof y === 'number' ? { ...page, x, y } : page
  })
}
function pagesNamed(doc: Y.Doc): Placed<CanvasNode>[] {
  const [plane, taken] = [planeOf(doc), takenOf(doc)]
  if (!taken.size) return []
  const named = new Set([...plane.values()].map((record) => cornerOf(record)?.page))
  return [...taken].flatMap(([id, was]) => {
    const thing = named.has(id) && !plane.has(id) ? nodeOf(was) : null
    return thing ? [{ thing, z: typeof was[Z] === 'number' ? was[Z] : Number.MAX_SAFE_INTEGER, id }] : []
  })
}
function inkChanged(doc: Y.Doc, previous: Canvas, changed: ReadonlySet<string>): Canvas | null {
  if (changed.size * 8 > previous.ink.length) return null
  const [plane, taken] = [planeOf(doc), takenOf(doc)]
  const pages = pagesOf(previous)
  const named = [...changed].map((id) => cornerOf(plane.get(id))?.page ?? '')
  if ([...changed, ...named, ...pages.map((page) => page.id)].some((id) => taken.has(id) && !plane.has(id))) return null
  const others = new Set([...previous.nodes, ...previous.edges].map((one) => one.id))
  const column = columnFrom(asStored(plane, pages), NO_NODES, previous)
  const fresh: Placed<InkStroke>[] = []
  for (const id of changed) {
    if (others.has(id)) return null
    const record = plane.get(id)
    if (!record) continue
    if (record.get(KIND) !== 'ink') return null
    const drawn = read(record, NO_NODES)
    if (!drawn || !isInk(drawn)) return null
    fresh.push({ thing: column.read(drawn, record), z: placeOf(record), id })
  }
  const ink = previous.ink.filter((one) => !changed.has(one.id))
  const placed = (one: InkStroke): Placed<InkStroke> => {
    const record = plane.get(one.id)
    return { thing: one, z: record ? placeOf(record) : Number.MAX_SAFE_INTEGER, id: one.id }
  }
  for (const place of fresh.sort(stacked)) {
    let low = 0
    let high = ink.length
    while (low < high) {
      const middle = (low + high) >> 1
      const other = ink[middle]
      if (other && stacked(placed(other), place) < 0) low = middle + 1
      else high = middle
    }
    ink.splice(low, 0, place.thing)
  }
  const at: Record<string, number> = {}
  for (const thing of [...previous.nodes, ...previous.edges]) at[thing.id] = previous.at[thing.id] ?? 0
  for (const thing of ink) {
    const id = thing.id
    const when = changed.has(id) ? plane.get(id)?.get(AT) : previous.at[id]
    at[id] = typeof when === 'number' ? when : 0
  }
  const kept = (times: Record<string, number> = {}) => {
    const out: Record<string, number> = {}
    for (const [id, when] of Object.entries(times)) if (!changed.has(id)) out[id] = when
    return out
  }
  const moved = kept(previous.moved)
  const gone = { ...kept(previous.gone), ...goneIn(doc, changed) }
  for (const id of changed) {
    const shifted = plane.get(id)?.get(MOVED)
    if (typeof shifted === 'number') moved[id] = shifted
  }
  return canvasOf(doc, previous, { nodes: previous.nodes, edges: previous.edges, ink, at, gone }, moved)
}
function canvasOf(
  doc: Y.Doc,
  previous: Canvas | undefined,
  canvas: Omit<Canvas, 'moved' | 'extras'>,
  moved: Record<string, number>,
): Canvas {
  const extras = extrasOf(doc, previous)
  return {
    ...canvas,
    ...(Object.keys(moved).length ? { moved } : {}),
    ...(holdsExtras(extras) ? { extras } : {}),
  }
}
export function readPlane(doc: Y.Doc, previous?: Canvas, changed?: ReadonlySet<string>): Canvas {
  const quick = previous && changed ? inkChanged(doc, previous, changed) : null
  if (quick) return quick
  const plane = planeOf(doc)
  const kept = previous && changed ? things(previous) : null
  const held = (id: string) => (changed?.has(id) ? undefined : kept?.get(id))
  const nodes: Placed<CanvasNode>[] = []
  const later: { record: Y.Map<unknown>; z: number; id: string }[] = []
  const at: Record<string, number> = {}
  const moved: Record<string, number> = {}
  for (const [id, record] of plane) {
    const z = placeOf(record)
    const when = record.get(AT)
    at[id] = typeof when === 'number' ? when : 0
    const shifted = record.get(MOVED)
    if (typeof shifted === 'number') moved[id] = shifted
    if (record.get(KIND) !== 'node') {
      later.push({ record, z, id })
      continue
    }
    const already = held(id)
    const node = already && !isInk(already) && !isEdge(already) ? already : read(record, NO_NODES)
    if (node && !isInk(node) && !isEdge(node)) nodes.push({ thing: node, z, id })
  }
  const named = pagesNamed(doc)
  const revived = new Set(named.map((one) => one.id))
  for (const page of named) {
    nodes.push(page)
    at[page.id] = (buriedOf(doc).get(page.id) ?? 0) + 1
    const shifted = takenOf(doc).get(page.id)?.[MOVED]
    if (typeof shifted === 'number') moved[page.id] = shifted
  }
  nodes.sort(stacked)
  const there = new Set(nodes.map((one) => one.id))
  const pages = nodes.map((one) => one.thing).filter(isPage)
  const column = columnFrom(asStored(plane, pages), revived, kept ? previous : undefined)
  const laid = (thing: Thing, record: Y.Map<unknown>): Thing => {
    if (held(thing.id) !== thing) return column.read(thing, record)
    const again = column.stays(thing, record) ? null : read(record, there)
    return again ? column.read(again, record) : thing
  }
  const onPlane = nodes.map(({ thing, id }): CanvasNode => {
    const record = plane.get(id)
    if (isPage(thing)) return column.page(thing)
    const node = record ? laid(thing, record) : thing
    return isInk(node) || isEdge(node) ? thing : node
  })
  const edges: Placed<CanvasEdge>[] = []
  const ink: Placed<InkStroke>[] = []
  for (const { record, z, id } of later) {
    const drawn = held(id) ?? read(record, there)
    if (!drawn) continue
    if (isEdge(drawn)) {
      if (there.has(drawn.fromNode) && there.has(drawn.toNode)) edges.push({ thing: drawn, z, id })
      continue
    }
    const thing = laid(drawn, record)
    if (isInk(thing)) ink.push({ thing, z, id })
  }
  edges.sort(stacked)
  ink.sort(stacked)
  const gone = goneIn(
    doc,
    [...buriedOf(doc).keys()].filter((id) => !revived.has(id)),
  )
  const bare = <T extends Thing>(list: Placed<T>[]) => list.map((one) => one.thing)
  return canvasOf(doc, previous, { nodes: onPlane, edges: bare(edges), ink: bare(ink), at, gone }, moved)
}
export const planeIsEmpty = (doc: Y.Doc): boolean => planeOf(doc).size === 0 && buriedOf(doc).size === 0
