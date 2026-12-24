import { type Canvas, isPage, type PageNode, type Thing } from '@orden/markdown/canvas'
import { laidOut, movedBy, pagesOf, placing } from '@orden/markdown/pages'
import type * as Y from 'yjs'

export const ON = 'on'
const PLACE: readonly string[] = ['x', 'y', 'points']
export const PLACED: readonly string[] = [...PLACE, ON]
interface Corner {
  readonly page: string
  readonly x: number
  readonly y: number
}
type Field = (key: string) => unknown
const OFF: Corner = { page: '', x: 0, y: 0 }
const cornerAt = ({ id, x, y }: PageNode): Corner => ({ page: id, x, y })
const sameCorner = (one: Corner | undefined, other: Corner | undefined): boolean =>
  !!one && one.x === other?.x && one.y === other.y
function spotOf(field: Field): readonly unknown[] {
  const points = field('points')
  return Array.isArray(points) ? points.slice(0, 2) : [field('x'), field('y')]
}
export function cornersIn(canvas: Canvas): (thing: Thing) => Corner | null {
  const pages = pagesOf(canvas)
  if (!pages.length) return () => null
  const placed = placing(pages)
  return (thing) => {
    if ('fromNode' in thing || (!('points' in thing) && isPage(thing))) return null
    const { page } = placed(thing)
    return page ? cornerAt(page) : OFF
  }
}
export function placeWritten(fields: Readonly<Record<string, unknown>>, { page, x, y }: Corner): [string, unknown][] {
  const place = PLACE.filter((key) => key in fields).map((key): [string, unknown] => [key, fields[key]])
  return [...place, [ON, [page, x, y, ...spotOf((key) => fields[key])]]]
}
export function pinned(
  record: Y.Map<unknown>,
  fields: Readonly<Record<string, unknown>>,
  corner: Corner | null,
): readonly unknown[] | undefined {
  if (!corner || cornerOf(record)) return undefined
  const [left, top] = spotOf((key) => record.get(key))
  const [wasLeft, wasTop] = spotOf((key) => fields[key])
  const [across, down] = [Number(left) - Number(wasLeft), Number(top) - Number(wasTop)]
  if (!Number.isFinite(across + down)) return undefined
  return [corner.page, corner.x + across, corner.y + down, left, top]
}
export function cornerOf(record: Y.Map<unknown> | undefined): Corner | null {
  const on = record?.get(ON)
  if (!record || !Array.isArray(on)) return null
  const [page, x, y, ...spot] = on as unknown[]
  if (typeof page !== 'string' || typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x + y)) return null
  return spotOf((key) => record.get(key)).every((one, at) => one === spot[at]) ? { page, x, y } : null
}
export const standsAt = (record: Y.Map<unknown>, page: PageNode): boolean =>
  record.get('x') === page.x && record.get('y') === page.y
export interface Column {
  page(page: PageNode): PageNode
  read<T extends Thing>(thing: T, record: Y.Map<unknown>): T
  stays(thing: Thing, record: Y.Map<unknown>): boolean
}
export function columnFrom(stored: readonly PageNode[], taken: ReadonlySet<string>, previous?: Canvas): Column {
  const pages = laidOut(stored)
  const asStored = pages.every((page, at) => page === stored[at])
  const last = previous ? pagesOf(previous) : []
  const corners = (all: readonly PageNode[]) => new Map(all.map((page) => [page.id, cornerAt(page)]))
  const [before, now] = [corners(last), corners(pages)]
  const still = before.size === now.size && [...now].every(([id, corner]) => sameCorner(corner, before.get(id)))
  const stood = placing(stored.filter(({ id }) => !taken.has(id)).sort((one, other) => one.y - other.y))
  const lay = placing(last)
  return {
    page(page) {
      const is = now.get(page.id)
      return !is || sameCorner(cornerAt(page), is) ? page : { ...page, x: is.x, y: is.y }
    },
    read(thing, record) {
      const under = asStored ? null : stood(thing).page
      const was = cornerOf(record) ?? (under && cornerAt(under))
      const is = was && now.get(was.page)
      return !is || sameCorner(was, is) ? thing : movedBy(thing, is.x - was.x, is.y - was.y)
    },
    stays(thing, record) {
      if (still) return true
      const id = cornerOf(record)?.page ?? lay(thing).page?.id
      return !id || sameCorner(before.get(id), now.get(id))
    },
  }
}
