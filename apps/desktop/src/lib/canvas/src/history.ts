import type { Canvas, Thing } from '@orden/markdown/canvas'
import { changeBetween, equal, LOOK } from '@orden/markdown/canvas-diff'
import { laidOnPages, pagesOf, type Placed, placing } from '@orden/markdown/pages'

export const KEPT = 60
export class CanvasHistory {
  private past: Canvas[] = []
  private future: Canvas[] = []
  get canUndo(): boolean {
    return this.past.length > 0
  }
  get canRedo(): boolean {
    return this.future.length > 0
  }
  record(before: Canvas) {
    this.past.push(before)
    if (this.past.length > KEPT) this.past.shift()
    this.future = []
  }
  undo(current: Canvas): Canvas | null {
    const before = this.past.pop()
    if (!before) return null
    this.future.unshift(current)
    return before
  }
  drop(): Canvas | null {
    return this.past.pop() ?? null
  }
  redo(current: Canvas): Canvas | null {
    const after = this.future.shift()
    if (!after) return null
    this.past.push(current)
    return after
  }
  clear() {
    this.past = []
    this.future = []
  }
  carry(ours: Canvas, theirs: Canvas) {
    if (!this.past.length && !this.future.length) return
    const { after, touched } = changeBetween(ours, theirs)
    if (after === ours) return
    const changed = new Set(touched.changed)
    const removed = new Set(touched.removed)
    const shifted = new Set(touched.shifted)
    const placed = placing(pagesOf(theirs))
    const news = [...theirs.nodes, ...theirs.ink].filter((one) => changed.has(one.id)).map(placed)
    const written = new Set(news.map((one) => one.page?.id))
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
      const cards = new Set(nodes.map((node) => node.id))
      const edges = edgesOf(held.edges.map(mine))
        .map((edge) => edge.drawn)
        .filter((edge) => cards.has(edge.fromNode) && cards.has(edge.toNode))
      const out: Canvas = { ...held, nodes, edges, ink }
      for (const name of look) Object.assign(out, { [name]: theirs[name] })
      if (out.extras === undefined) delete out.extras
      return out
    }
    this.past = this.past.map(change)
    this.future = this.future.map(change)
  }
}
function laidBy<T extends { readonly id: string }>(
  order: readonly T[],
  stays: readonly T[],
  placed: (one: T) => T | null,
): T[] {
  const standing = new Set(stays.map((one) => one.id))
  const runs = new Map<string | null, T[]>()
  let left: string | null = null
  for (const one of order) {
    if (standing.has(one.id)) {
      left = one.id
      continue
    }
    const next = placed(one)
    if (!next) continue
    const run = runs.get(left)
    if (run) run.push(next)
    else runs.set(left, [next])
  }
  const out = [...(runs.get(null) ?? [])]
  for (const one of stays) {
    out.push(one)
    if (one.id !== left) for (const over of runs.get(one.id) ?? []) out.push(over)
  }
  return left === null ? out : [...out, ...(runs.get(left) ?? [])]
}
