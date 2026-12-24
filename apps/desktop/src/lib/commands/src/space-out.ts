import { type DialogAnswer, sayNotice } from '@orden/contracts'
import { joinPath } from '../../platform/src/api'
import { protection } from '../../protect/src/api'
import { exportSpace } from '../../web-backend/src/api'

export async function exportUnprotected(
  space: { root: string; name: string },
  metaOf: Parameters<typeof exportSpace>[2],
  answer: DialogAnswer | undefined,
): Promise<string | null> {
  if (protection.covering(space.root).length) {
    sayNotice('This space is protected, so it is not exported.')
    return null
  }
  let left = 0
  const leftOut = (path: string, dir: boolean) => {
    const kept = protection.covering(joinPath(space.root, path)).length > 0
    if (kept && !dir) left++
    return kept
  }
  try {
    return await exportSpace(space.root, space.name, metaOf, leftOut, answer)
  } finally {
    if (left) sayNotice(left === 1 ? 'One protected file was left out.' : `${left} protected files were left out.`)
  }
}
