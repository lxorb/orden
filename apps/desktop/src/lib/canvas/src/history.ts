import type { Canvas, Thing } from '@orden/markdown/canvas'
import { changeBetween, equal, LOOK } from '@orden/markdown/canvas-diff'
import { joining, laidOnPages, pagesOf, pagesUnder, type Placed, placing } from '@orden/markdown/pages'

export const KEPT = 60
export interface Ways {
  readonly undo: readonly Canvas[]
  readonly redo: readonly Canvas[]
}
export const NO_WAYS: Ways = { undo: [], redo: [] }
export const recorded = ({ undo }: Ways, before: Canvas): Ways => ({ undo: [before, ...undo].slice(0, KEPT), redo: [] })
export function walked(ways: Ways, way: keyof Ways, current: Canvas): Ways {
  const other = way === 'undo' ? 'redo' : 'undo'
  return { ...ways, [way]: ways[way].slice(1), [other]: [current, ...ways[other]] }
}
export function carried(ways: Ways, ours: Canvas, theirs: Canvas): Ways {
  if (!ways.undo.length && !ways.redo.length) return ways
  const { after, touched } = changeBetween(ours, theirs)
  if (after === ours) return ways
  const changed = new Set(touched.changed)
  const removed = new Set(touched.removed)
  const shifted = new Set(touched.shifted)
  const placed = placing(pagesOf(theirs))
  const news = [...theirs.nodes, ...theirs.ink].filter((one) => changed.has(one.id)).map(placed)
  const written = pagesUnder(news)
  const carrying = <T extends Thing>(was: readonly T[], is: readonly T[]) => {
    const known = new Set(was.flatMap((one) => (written.has(one.id) ? [] : [one.id])))
    const order = is.map(placed)
    const now = new Map(order.filter((one) => changed.has(one.id)).map((one) => [one.id, one]))
    return (held: readonly Placed<T>[]): Placed<T>[] => {
      const mine = new Map(held.map((one) => [one.id, now.get(one.id) ?? one]))
      const stays = [...mine.values()].filter(
        (one) => !removed.has(one.id) && !removed.has(one.page?.id ?? '') && !shifted.has(one.id),
      )
      return laidBy(order, stays, (one) => mine.get(one.id) ?? (known.has(one.id) ? null : one))
    }
  }
  const nodesOf = carrying(ours.nodes, theirs.nodes)
  const edgesOf = carrying(ours.edges, theirs.edges)
  const inkOf = carrying(ours.ink, theirs.ink)
  const look = LOOK.filter((name) => !equal(ours[name] ?? null, theirs[name] ?? null))
  const change = (held: Canvas): Canvas => {
    const mine = placing(pagesOf(held))
    const { nodes, ink } = laidOnPages(nodesOf(held.nodes.map(mine)), inkOf(held.ink.map(mine)))
    const edges = joining(
      edgesOf(held.edges.map(mine)).map((edge) => edge.drawn),
      new Set(nodes.map((node) => node.id)),
    )
    const out: Canvas = { ...held, nodes, edges, ink }
    for (const name of look) Object.assign(out, { [name]: theirs[name] })
    if (out.extras === undefined) delete out.extras
    return out
  }
  return { undo: ways.undo.map(change), redo: ways.redo.map(change) }
}
function laidBy<T extends { readonly id: string }>(
  order: readonly T[],
  stays: readonly T[],
  placed: (one: T) => T | null,
): T[] {
  const standing = new Set(stays.map((one) => one.id))
  const runs = new Map<string, T[]>()
  const out: T[] = []
  let run = out
  for (const one of order) {
    const next = standing.has(one.id) ? null : placed(one)
    if (next) run.push(next)
    else if (standing.has(one.id)) runs.set(one.id, (run = []))
  }
  for (const one of stays) {
    out.push(one)
    const over = runs.get(one.id) ?? []
    if (over !== run) for (const each of over) out.push(each)
  }
  return run === out ? out : [...out, ...run]
}
