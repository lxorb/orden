import type { Canvas, Thing } from '@orden/markdown/canvas'
import { changeBetween, equal, LOOK } from '@orden/markdown/canvas-diff'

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
    const carrying = <T extends Thing>(was: readonly T[], is: readonly T[]) => {
      const now = new Map(is.filter((one) => changed.has(one.id)).map((one) => [one.id, one]))
      const known = new Set(was.map((one) => one.id))
      const added = [...now.values()].filter((one) => !known.has(one.id))
      return (held: readonly T[]): T[] => {
        const there = new Set(held.map((one) => one.id))
        return [
          ...held.filter((one) => !removed.has(one.id)).map((one) => now.get(one.id) ?? one),
          ...added.filter((one) => !there.has(one.id)),
        ]
      }
    }
    const nodesOf = carrying(ours.nodes, theirs.nodes)
    const edgesOf = carrying(ours.edges, theirs.edges)
    const inkOf = carrying(ours.ink, theirs.ink)
    const look = LOOK.filter((name) => !equal(ours[name] ?? null, theirs[name] ?? null))
    const change = (held: Canvas): Canvas => {
      const nodes = nodesOf(held.nodes)
      const cards = new Set(nodes.map((node) => node.id))
      const edges = edgesOf(held.edges).filter((edge) => cards.has(edge.fromNode) && cards.has(edge.toNode))
      const out: Canvas = { ...held, nodes, edges, ink: inkOf(held.ink) }
      for (const name of look) Object.assign(out, { [name]: theirs[name] })
      if (out.extras === undefined) delete out.extras
      return out
    }
    this.past = this.past.map(change)
    this.future = this.future.map(change)
  }
}
