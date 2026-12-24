import type { Entry } from '@orden/contracts'
import { type Base, readBase, writeBase } from '@orden/bases'
import { links } from '../../link-index/src/api'
import { movedTo, relativeTo } from '../../platform/src/api'
import { filesUnder, workspace, writeUnasked } from '../../workspace/src/api'
import { drawnFences } from './drawn-fences'

function movedId(id: string, from: string, to: string): string {
  if (id === from) return to
  if (id.startsWith(`${from}#`) || id.startsWith(`${from}/`)) return to + id.slice(from.length)
  return id
}
function movedOrder(base: Base, from: string, to: string): Base | null {
  let changed = false as boolean
  const views = base.views.map((view) => {
    const order = view.orden.order
    if (!order) return view
    const next = Object.fromEntries(
      Object.entries(order).map(([group, ids]) => {
        const moved = ids.map((id) => movedId(id, from, to))
        if (moved.some((id, at) => id !== ids[at])) changed = true
        return [group, moved]
      }),
    )
    return { ...view, orden: { ...view.orden, order: next } }
  })
  return changed ? { ...base, views } : null
}
export function movedWords(text: string, fenced: boolean, was: string, now: string): string | null {
  const rewrite = (words: string): string | null => {
    let base: Base
    try {
      base = readBase(words)
    } catch {
      return null
    }
    const next = movedOrder(base, was, now)
    return next ? writeBase(next, words) : null
  }
  if (!fenced) return rewrite(text)
  let after = text
  for (const fence of drawnFences(text).reverse()) {
    const next = fence.margin ? rewrite(fence.words) : null
    if (next === null) continue
    const body = next.endsWith('\n') ? next : `${next}\n`
    after = after.slice(0, fence.from) + body + after.slice(fence.to)
  }
  return after === text ? null : after
}
export async function orderMoved(tree: Entry, root: string, from: string, to: string): Promise<void> {
  const was = relativeTo(root, from)
  const now = relativeTo(root, to)
  if (!was || !now || was === now) return
  const files = filesUnder(tree)
    .filter((one) => /\.base$/i.test(one.name))
    .map(({ path }) => ({ path: movedTo(path, from, to) ?? path, fenced: false }))
  const notes = links.basesIn(root).map((path) => ({ path: movedTo(path, from, to) ?? path, fenced: true }))
  const changes = [...files, ...notes].map(({ path, fenced }) => ({
    path,
    make: (words: string) => (words.includes(was) ? movedWords(words, fenced, was, now) : null),
  }))
  await writeUnasked(workspace, changes, { anyFile: true })
}
