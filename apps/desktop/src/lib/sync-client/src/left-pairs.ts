import type { LeftSpace } from '../../sync-left/src/api'
import { samePath } from '../../platform/src/api'

export interface LeftPair {
  root: string
  spaceId: string
  role: string
}
export function pairsLeft(
  left: Record<string, LeftSpace>,
  local: readonly string[],
  remote: readonly { id: string; role: string }[],
  paired: readonly { root: string; spaceId: string }[],
): LeftPair[] {
  const roots = paired.map((one) => one.root)
  const spaces = new Set(paired.map((one) => one.spaceId))
  const out: LeftPair[] = []
  for (const [kept, { spaceId }] of Object.entries(left)) {
    const space = remote.find((candidate) => candidate.id === spaceId)
    const root = local.find((here) => samePath(here, kept))
    if (!space || root === undefined) continue
    if (roots.some((had) => samePath(had, root)) || spaces.has(spaceId)) continue
    roots.push(root)
    spaces.add(spaceId)
    out.push({ root, spaceId, role: space.role })
  }
  return out
}
