import { type DialogAnswer, sayNotice } from '@orden/contracts'
import { joinPath } from '../../platform/src/api'
import { protection } from '../../protect/src/api'
import { exportSpace } from '../../web-backend/src/api'

export const SPACE_PROTECTED = 'This space is protected, so it is not exported.'
export function leftOutWords(count: number): string {
  return count === 1 ? 'One protected file was left out.' : `${String(count)} protected files were left out.`
}
export async function exportUnprotected(
  space: { root: string; name: string },
  metaOf: Parameters<typeof exportSpace>[2],
  answer: DialogAnswer | undefined,
): Promise<string | null> {
  if (protection.covering(space.root).length) {
    sayNotice(SPACE_PROTECTED)
    return null
  }
  let left = 0
  const leftOut = (path: string) => {
    const kept = protection.covering(joinPath(space.root, path)).length > 0
    if (kept) left++
    return kept
  }
  const out = await exportSpace(space.root, space.name, metaOf, leftOut, answer)
  if (out !== null && left) sayNotice(leftOutWords(left))
  return out
}
