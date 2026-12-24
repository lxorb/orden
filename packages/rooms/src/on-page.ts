import { type Canvas, isPage, type PageNode, type Thing } from '@orden/markdown/canvas'
import { type Corner, movedBy, pagesOf, placing, shiftsOn } from '@orden/markdown/pages'
import type * as Y from 'yjs'

export const ON = 'on'
const PLACE: readonly string[] = ['x', 'y', 'points']
export const PLACED: readonly string[] = [...PLACE, ON]
export type Fields = Record<string, unknown>
export interface Said {
  get(key: string): unknown
}
type On = readonly unknown[]
const OFF: Corner = { id: '', x: 0, y: 0 }
export const saidIn = (fields: Readonly<Fields>): Said => ({ get: (key) => fields[key] })
function spotOf(said: Said): readonly unknown[] {
  const points = said.get('points')
  return Array.isArray(points) ? points.slice(0, 2) : [said.get('x'), said.get('y')]
}
function shiftFrom(thing: Thing, said: Said): [number, number] {
  const at = 'points' in thing ? thing.points[0] : 'x' in thing ? thing : undefined
  const [left, top] = spotOf(said)
  return [Number(left) - (at?.x ?? NaN), Number(top) - (at?.y ?? NaN)]
}
export function cornersIn(canvas: Canvas): (thing: Thing) => Corner | null {
  const pages = pagesOf(canvas)
  const placed = placing(pages)
  return (thing) => {
    if (!pages.length || 'fromNode' in thing || (!('points' in thing) && isPage(thing))) return null
    return placed(thing).page ?? OFF
  }
}
export function placeWritten(fields: Readonly<Fields>, { id, x, y }: Corner): [string, unknown][] {
  const place = PLACE.filter((key) => key in fields).map((key): [string, unknown] => [key, fields[key]])
  return [...place, [ON, [id, x, y, ...spotOf(saidIn(fields))]]]
}
export function cornerOf(said: Said): Corner | null {
  const on = said.get(ON)
  if (!Array.isArray(on)) return null
  const [id, x, y, ...spot] = on as unknown[]
  if (typeof id !== 'string' || typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x + y)) return null
  return spotOf(said).every((one, at) => one === spot[at]) ? { id, x, y } : null
}
const far = (by: number): boolean => Math.abs(by) >= 1
export type Laying = <T extends Thing>(said: Said, held: T | undefined, read: () => T | null) => T | null
export function columnFrom(stored: readonly PageNode[], taken: ReadonlySet<string>): Laying {
  const shift = shiftsOn(stored)
  const still = stored.every((page) => shift(page).every((by) => !by))
  const stood = placing(stored.filter(({ id }) => !taken.has(id)).sort((one, other) => one.y - other.y))
  return (said, held, read) => {
    const corner = cornerOf(said)
    const fresh = corner || still ? null : read()
    const [x, y] = shift(corner ?? (fresh && stood(fresh).page))
    if (held) {
      const [across, down] = shiftFrom(held, said)
      if (!far(across + x) && !far(down + y)) return held
    }
    const thing = fresh ?? read()
    return thing && movedBy(thing, x, y)
  }
}
const seen = new WeakMap<Y.Doc, Map<string, On>>()
const spotted = (id: string, said: Said) => JSON.stringify([id, ...spotOf(said)])
export function cornerSeen(said: Said, thing: Thing, corner: Corner | null): Corner | null {
  const [across, down] = shiftFrom(thing, said)
  return cornerOf(said) ?? (corner && { id: corner.id, x: corner.x + across, y: corner.y + down })
}
export function remember(doc: Y.Doc, id: string, said: Said, at = cornerOf(said)) {
  if (!at || !Number.isFinite(at.x + at.y)) return
  const held = seen.get(doc) ?? new Map<string, On>()
  seen.set(doc, held.set(spotted(id, said), [at.id, at.x, at.y, ...spotOf(said)]))
}
export const remembered = (doc: Y.Doc, id: string, said: Said): On | undefined =>
  cornerOf(said) ? undefined : seen.get(doc)?.get(spotted(id, said))
