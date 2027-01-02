import { oneEdit } from '@orden/markdown/edits'
import {
  type Canvas,
  type CanvasEdge,
  edgeOf,
  type InkStroke,
  isPage,
  nodeOf,
  packed,
  strokeOf,
  type Thing,
} from '@orden/markdown/canvas'
import { extrasRead, extrasText, holdsExtras } from '@orden/markdown/canvas-extras'
import { type Hunk, hunksOf, standing } from '@orden/markdown/canvas-diff'
import { joining, pagesOf } from '@orden/markdown/pages'
import * as Y from 'yjs'
import {
  columnFrom,
  cornerOf,
  cornerSeen,
  cornersIn,
  type Fields,
  ON,
  placeWritten,
  remember,
  type Said,
  saidIn,
} from './on-page'
import { textops } from './textops'

const PLANE = 'canvas'
const BURIED = 'gone'
const TAKEN = 'taken'
export const EXTRAS = 'extras'
const HELD = 'held'
const CARRIED = {
  nodes: 'things',
  edges: 'things',
  ink: 'things',
  at: 'times',
  gone: 'times',
  moved: 'times',
  extras: 'extras',
  icon: 'look',
  iconColor: 'look',
} as const satisfies Record<keyof Canvas, 'things' | 'times' | 'extras' | 'look'>
type Look = { [K in keyof Canvas]-?: (typeof CARRIED)[K] extends 'look' ? K : never }[keyof Canvas]
const LOOKS = Object.entries(CARRIED).flatMap(([name, by]) => (by === 'look' ? [name as Look] : []))
type ThingKind = 'node' | 'edge' | 'ink'
const KIND = 'kind'
const AT = 'at'
const Z = 'z'
const MOVED = 'moved'
const ADDED: readonly string[] = [KIND, AT, Z, MOVED, ON]
type Plane = Y.Map<Y.Map<unknown>>
export const planeOf = (doc: Y.Doc): Plane => doc.getMap(PLANE)
export const buriedOf = (doc: Y.Doc): Y.Map<number> => doc.getMap(BURIED)
export const takenOf = (doc: Y.Doc): Y.Map<Fields> => doc.getMap(TAKEN)
const deletions = new WeakMap<Y.Doc, Map<string, Fields>>()
export function deletedHere(doc: Y.Doc): Map<string, Fields> {
  const held = deletions.get(doc) ?? new Map<string, Fields>()
  deletions.set(doc, held)
  return held
}
export const rootsOf = (doc: Y.Doc): Y.Map<unknown>[] =>
  [PLANE, BURIED, TAKEN, EXTRAS].map((name) => doc.getMap<unknown>(name))
const extrasIn = (canvas?: Canvas): string | undefined =>
  holdsExtras(canvas?.extras) ? extrasText(canvas.extras) : undefined
function putExtras(doc: Y.Doc, canvas: Canvas) {
  const [held, text] = [doc.getMap<string>(EXTRAS), extrasIn(canvas)]
  if (held.get(HELD) === text) return
  if (text === undefined) held.delete(HELD)
  else held.set(HELD, text)
}
export function seedBeside(doc: Y.Doc, canvas: Canvas) {
  if (holdsExtras(canvas.extras)) putExtras(doc, canvas)
  putLook(doc, canvas)
  putMoved(doc, canvas)
}
function putMoved(doc: Y.Doc, { moved = {} }: Canvas) {
  for (const [id, when] of Object.entries(moved)) {
    const record = planeOf(doc).get(id)
    if (record && record.get(MOVED) !== when) record.set(MOVED, when)
  }
}
const lookIn = (doc: Y.Doc): Y.Map<string | null> => doc.getMap(EXTRAS)
export function putLook(doc: Y.Doc, after: Canvas, before: Partial<Canvas> = {}) {
  for (const name of LOOKS)
    if ((after[name] ?? null) !== (before[name] ?? null)) lookIn(doc).set(name, after[name] ?? null)
}
export function tellLook(doc: Y.Doc, was: Canvas, is: Canvas) {
  if (knowsLook(doc) || LOOKS.every((name) => (is[name] ?? null) === (was[name] ?? null))) return
  for (const name of LOOKS) lookIn(doc).set(name, was[name] ?? null)
}
export const knowsLook = (doc: Y.Doc): boolean => LOOKS.some((name) => lookIn(doc).has(name))
function lookOf(doc: Y.Doc): Pick<Canvas, Look> {
  return knowsLook(doc) ? Object.fromEntries(LOOKS.map((name) => [name, lookIn(doc).get(name) ?? null])) : {}
}
const isInk = (thing: Thing): thing is InkStroke => 'points' in thing
const isEdge = (thing: Thing): thing is CanvasEdge => 'fromNode' in thing
const kindOf = (thing: Thing): ThingKind => (isInk(thing) ? 'ink' : isEdge(thing) ? 'edge' : 'node')
function fieldsOf(thing: Thing): Fields {
  if (!isInk(thing)) return { ...thing }
  const fields: Fields = { ...thing, points: packed(thing) }
  delete fields.unit
  return fields
}
function same(one: unknown, other: unknown): boolean {
  if (one === other) return true
  if (!Array.isArray(one) || !Array.isArray(other)) return false
  return one.length === other.length && one.every((value, at) => value === other[at])
}
const moves = (held: Said, place: ReturnType<typeof placeWritten>): boolean =>
  place.some(([key, value]) => {
    const current = held.get(key)
    return (key !== ON || current !== undefined) && !same(current, value)
  })
function typed(text: Y.Text, words: string) {
  const held = text.toJSON()
  const change = oneEdit(held, words)
  if (!change) return
  const { from, to, insert } = change
  if (from === to) text.insert(from, insert)
  else if (insert) textops(text, held, words)
  else text.delete(from, to - from)
}
function put(
  plane: Plane,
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
  if (moves(held, place)) for (const [key, value] of place) held.set(key, value)
  for (const [key, value] of Object.entries(fields)) {
    const current = held.get(key)
    if (key === WORDS && typeof value === 'string' && current instanceof Y.Text) {
      typed(current, value)
      continue
    }
    if (!same(current, value)) held.set(key, shared(key, value))
  }
  for (const key of [...held.keys()]) if (!ADDED.includes(key) && !(key in fields)) held.delete(key)
  if (held.get(AT) !== at) held.set(AT, at)
  return false
}
const WORDS = 'text'
const shared = (key: string, value: unknown): unknown =>
  key === WORDS && typeof value === 'string' ? new Y.Text(value) : value
interface Row {
  readonly id: string
  readonly z: number
  readonly kind: unknown
  readonly said: Said
  readonly fields: () => Fields
}
function rowOf(id: string, said: Said, fields: () => Fields): Row {
  const z = said.get(Z)
  return { id, z: typeof z === 'number' ? z : Number.MAX_SAFE_INTEGER, kind: said.get(KIND), said, fields }
}
function rowsAt(plane: Plane, ids: Iterable<string>): Row[] {
  return [...ids].flatMap((id) => {
    const record = plane.get(id)
    return record ? [rowOf(id, record, () => record.toJSON())] : []
  })
}
const under = (one: Row, other: Row): boolean => (one.z !== other.z ? one.z < other.z : one.id < other.id)
const inOrder = (rows: Row[]): Row[] => rows.sort((one, other) => (under(one, other) ? -1 : 1))
function restack(plane: Plane, after: readonly Thing[], hunks: readonly Hunk<Thing>[], fresh: ReadonlySet<string>) {
  const rows = (from: number, to: number) =>
    rowsAt(
      plane,
      after.slice(Math.max(0, from), to).map((one) => one.id),
    )
  for (const { at, is } of hunks) {
    if (!is.length) continue
    let end = at + is.length
    const [[floor], middle, [ceiling]] = [rows(at - 1, at), rows(at, end), rows(end, end + 1)]
    const inside = middle.filter(
      (row) => !fresh.has(row.id) && (!floor || under(floor, row)) && (!ceiling || under(row, ceiling)),
    )
    const kept = standing(inside, under)
    const stays = new Set(inside.filter((_, index) => kept.has(index)))
    let low = floor?.z
    let waiting: string[] = []
    const pass = (row: Row, stands: boolean) => {
      if (!stands || !between(plane, waiting, low, row.z)) return void waiting.push(row.id)
      waiting = []
      low = row.z
    }
    for (const row of middle) pass(row, stays.has(row))
    for (; waiting.length && end < after.length; end++) for (const row of rows(end, end + 1)) pass(row, true)
    between(plane, waiting, low)
  }
}
function between(plane: Plane, waiting: readonly string[], low?: number, high?: number): boolean {
  const count = waiting.length
  const apart = low !== undefined && high !== undefined ? (high - low) / (count + 1) : 1
  const from = low ?? (high ?? count) - count - 1
  const places = waiting.map((_, at) => from + apart * (at + 1))
  if (high !== undefined && !places.every((z, at) => z > (places[at - 1] ?? from) && z < high)) return false
  waiting.forEach((id, at) => plane.get(id)?.set(Z, places[at]))
  return true
}
const thingsIn = ({ nodes, edges, ink }: Canvas): Thing[] => [...nodes, ...edges, ...ink]
export function seedPlane(doc: Y.Doc, canvas: Canvas) {
  const [plane, buried] = [planeOf(doc), buriedOf(doc)]
  for (const [z, thing] of thingsIn(canvas).entries()) put(plane, thing, canvas.at[thing.id] ?? 0, { z })
  for (const [id, when] of Object.entries(canvas.gone)) buried.set(id, when)
}
function putBack(doc: Y.Doc, canvas: Canvas) {
  const [plane, taken] = [planeOf(doc), takenOf(doc)]
  if (!taken.size) return
  for (const { id } of pagesOf(canvas)) {
    const was = taken.get(id)
    if (was && !plane.has(id)) plane.set(id, new Y.Map(Object.entries({ ...was, [AT]: canvas.at[id] ?? 0 })))
  }
}
function onChangedPages(
  plane: Plane,
  after: Canvas,
  was: ReadonlyMap<string, Thing>,
  is: ReadonlyMap<string, Thing>,
): Thing[] {
  const moving = new Set<string>()
  for (const page of pagesOf(after)) {
    const record = is.has(page.id) ? plane.get(page.id) : undefined
    if (record && (record.get('x') !== page.x || record.get('y') !== page.y)) moving.add(page.id)
  }
  const going = new Set([...was].flatMap(([id, thing]) => ('paper' in thing && !is.has(id) ? [id] : [])))
  if (!moving.size && !going.size) return []
  const cornerIn = cornersIn(after)
  return [...after.nodes, ...after.ink].filter((thing) => {
    const record = plane.get(thing.id)
    return record && (moving.has(cornerIn(thing)?.id ?? '') || going.has(cornerOf(record)?.id ?? ''))
  })
}
const byId = (things: readonly Thing[]): Map<string, Thing> => new Map(things.map((thing) => [thing.id, thing]))
export function pushPlane(doc: Y.Doc, before: Canvas, after: Canvas) {
  const [plane, buried, taken] = [planeOf(doc), buriedOf(doc), takenOf(doc)]
  putBack(doc, before)
  const lists = [
    { list: after.nodes, hunks: hunksOf<Thing>(before.nodes, after.nodes) },
    { list: after.edges, hunks: hunksOf<Thing>(before.edges, after.edges) },
    { list: after.ink, hunks: hunksOf<Thing>(before.ink, after.ink) },
  ]
  const hunks = lists.flatMap((one) => one.hunks)
  const [was, is] = [byId(hunks.flatMap((hunk) => hunk.was)), byId(hunks.flatMap((hunk) => hunk.is))]
  const [cornerWas, cornerIn] = [cornersIn(before), cornersIn(after)]
  const others = onChangedPages(plane, after, was, is)
  const stood = others.length ? byId(thingsIn(before)) : was
  const fresh = new Set<string>()
  const write = (thing: Thing) => {
    const [record, old] = [plane.get(thing.id), stood.get(thing.id)]
    if (record && old && !cornerOf(record)) remember(doc, old.id, record, cornerSeen(record, old, cornerWas(old)))
    if (put(plane, thing, after.at[thing.id] ?? 0, { corner: cornerIn(thing) })) fresh.add(thing.id)
  }
  for (const [id, thing] of is) if (was.get(id) !== thing || !plane.has(id)) write(thing)
  for (const thing of others) if (is.get(thing.id) === was.get(thing.id)) write(thing)
  for (const [id, thing] of was) {
    const record = is.has(id) ? undefined : plane.get(id)
    if (!record) continue
    const fields = record.toJSON()
    remember(doc, id, record, cornerSeen(record, thing, cornerWas(thing)))
    deletedHere(doc).set(id, fields)
    if ('paper' in thing) taken.set(id, fields)
    plane.delete(id)
  }
  for (const one of lists) restack(plane, one.list, one.hunks, fresh)
  if (after.moved !== before.moved) putMoved(doc, after)
  for (const [id, when] of Object.entries(after.gone)) {
    if (!plane.has(id) && buried.get(id) !== when) buried.set(id, when)
  }
  putLook(doc, after, before)
  if (after.extras !== before.extras && extrasIn(after) !== extrasIn(before)) putExtras(doc, after)
  for (const marks of [buried, taken]) for (const id of [...marks.keys()]) if (plane.has(id)) marks.delete(id)
}
function extrasOf(doc: Y.Doc, previous?: Canvas) {
  const text = doc.getMap<string>(EXTRAS).get(HELD)
  const extras = text !== undefined && extrasIn(previous) === text ? previous?.extras : extrasRead(text)
  return holdsExtras(extras) ? { extras } : {}
}
function pagesNamed(doc: Y.Doc): Row[] {
  const [plane, taken] = [planeOf(doc), takenOf(doc)]
  if (!taken.size) return []
  const named = new Set([...plane.values()].map((record) => cornerOf(record)?.id))
  return [...taken].flatMap(([id, was]) => (named.has(id) && !plane.has(id) ? [rowOf(id, saidIn(was), () => was)] : []))
}
function onlyInk(doc: Y.Doc, { nodes, edges }: Canvas, changed: ReadonlySet<string>): boolean {
  const [plane, taken] = [planeOf(doc), takenOf(doc)]
  const lost = (id: string) => taken.has(id) && !plane.has(id)
  if ([...nodes, ...edges].some(({ id }) => changed.has(id) || lost(id))) return false
  return [...changed].every((id) => {
    const record = plane.get(id)
    return record ? record.get(KIND) === 'ink' && !lost(cornerOf(record)?.id ?? '') : !lost(id)
  })
}
function slippedIn(plane: Plane, ink: InkStroke[], rows: readonly Row[], drawn: readonly InkStroke[]): InkStroke[] {
  const places = new Map(rows.map((row) => [row.id, row]))
  const parts: InkStroke[][] = []
  let from = 0
  for (const one of drawn) {
    const place = places.get(one.id)
    let [low, high] = [from, ink.length]
    while (place && low < high) {
      const middle = (low + high) >> 1
      const [other] = rowsAt(plane, [ink[middle]?.id ?? ''])
      if (other && under(other, place)) low = middle + 1
      else high = middle
    }
    parts.push(ink.slice(from, low), [one])
    from = low
  }
  return [...parts.flat(), ...ink.slice(from)]
}
export function readPlane(doc: Y.Doc, previous?: Canvas, changed?: ReadonlySet<string>): Canvas {
  const [plane, buried] = [planeOf(doc), buriedOf(doc)]
  const last = changed && previous
  const kept = last && onlyInk(doc, last, changed) ? last : undefined
  const named = kept ? [] : pagesNamed(doc)
  const revived = new Set(named.map((one) => one.id))
  const ids = kept && changed ? [...changed, ...pagesOf(kept).map((page) => page.id)] : plane.keys()
  const rows = inOrder([...rowsAt(plane, ids), ...named])
  const still = (times: Record<string, number> = {}) =>
    Object.fromEntries(Object.entries(kept ? times : {}).filter(([id]) => !changed?.has(id)))
  const [at, moved, gone] = [still(kept?.at), still(kept?.moved), still(kept?.gone)]
  for (const { id, said } of rows) {
    const [when, shifted] = [revived.has(id) ? (buried.get(id) ?? 0) + 1 : said.get(AT), said.get(MOVED)]
    at[id] = typeof when === 'number' ? when : 0
    if (typeof shifted === 'number') moved[id] = shifted
  }
  for (const id of (kept && changed) ?? buried.keys()) {
    const when = buried.get(id)
    if (typeof when === 'number' && !plane.has(id) && !revived.has(id)) gone[id] = when
  }
  const of = (kind: ThingKind) => rows.filter((row) => row.kind === kind)
  const nodesRead = of('node')
  const pages = nodesRead.flatMap(({ said, fields }) => {
    const page = said.get('type') === 'page' ? nodeOf(fields()) : null
    return page && isPage(page) ? [page] : []
  })
  const lay = columnFrom(pages, revived)
  const shown = <T extends Thing>(some: readonly Row[], were: readonly T[], read: (fields: Fields) => T | null) => {
    const held = new Map(were.map((one) => [one.id, one]))
    const unchanged = (id: string) => (changed?.has(id) ? undefined : held.get(id))
    return some.flatMap(({ id, said, fields }) => lay(said, unchanged(id), () => read(fields())) ?? [])
  }
  const nodes = kept?.nodes ?? shown(nodesRead, last?.nodes ?? [], nodeOf)
  const there = new Set(nodes.map((one) => one.id))
  const edges =
    kept?.edges ??
    joining(
      shown(of('edge'), last?.edges ?? [], (fields) => edgeOf(fields, there)),
      there,
    )
  const drawn = shown(of('ink'), kept ? [] : (last?.ink ?? []), (fields) =>
    strokeOf({ ...fields, points: Array.isArray(fields.points) ? fields.points : [] }),
  )
  const ink = kept
    ? slippedIn(
        plane,
        kept.ink.filter((one) => !changed?.has(one.id)),
        rows,
        drawn,
      )
    : drawn
  return {
    nodes,
    edges,
    ink,
    at,
    gone,
    ...(Object.keys(moved).length ? { moved } : {}),
    ...extrasOf(doc, previous),
    ...lookOf(doc),
  }
}
export const planeIsEmpty = (doc: Y.Doc): boolean =>
  planeOf(doc).size === 0 && buriedOf(doc).size === 0 && !knowsLook(doc)
