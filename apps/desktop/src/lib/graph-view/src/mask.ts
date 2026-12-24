import type { NoteGraph } from '../../graph/src/api'
import { radiusOf } from '../../graph-drawing/src/api'
import type { Keeps } from './filter'

export interface Mask {
  shown: Uint8Array
  tint: Int8Array
  radii: Float64Array
}
export function masked(
  { nodes, edges }: NoteGraph,
  by: {
    keeps: Keeps | null
    groups: readonly { colour: number; keeps: Keeps }[]
    orphans: boolean
    sized: boolean
    madeAt: ReadonlyMap<string, number>
    until: number | null
  },
): Mask {
  const shown = Uint8Array.from(nodes, (node) => {
    const yet = by.until === null || (by.madeAt.get(node.path ?? '') ?? 0) <= by.until
    return node.path !== null && yet && (by.keeps?.(node) ?? true) && (by.orphans || node.degree > 0) ? 1 : 0
  })
  for (const { a, b } of edges) {
    if (nodes[a]?.path === null && shown[b]) shown[a] = 1
    if (nodes[b]?.path === null && shown[a]) shown[b] = 1
  }
  return {
    shown,
    tint: Int8Array.from(nodes, (node) => by.groups.find((group) => group.keeps(node))?.colour ?? -1),
    radii: Float64Array.from(nodes, (node) => radiusOf(by.sized ? node.degree : 0)),
  }
}
