import type { FuzzyHit } from '@orden/scan/search/fuzzy'
import type { Hit } from '@orden/scan/search/match'
import type { Ended, Query } from '@orden/scan/search/query'
import type { Warmth } from '@orden/scan/search/warmth'
import { joinPath } from '../../../platform/src/api'
import { mountOf } from './roots'

export async function searchInternal(
  root: string,
  query: Query,
  terms: readonly string[],
  limit: number,
  onFound: (found: { hits: Hit[]; loose: FuzzyHit[] }) => void,
  excluded: readonly string[],
): Promise<Ended | null> {
  const at = mountOf(root)
  if (!at) return null
  const out = <T extends { path: string }>(hit: T): T => {
    const inside = hit.path.startsWith(`${at.mount.web}/`) ? hit.path.slice(at.mount.web.length + 1) : ''
    return inside ? { ...hit, path: joinPath(at.mount.root, inside) } : hit
  }
  const { searchRows } = await import('../web/search')
  return searchRows(
    at.web,
    query,
    terms,
    limit,
    (found) => {
      onFound({ hits: found.hits.map(out), loose: found.loose.map(out) })
    },
    excluded,
  )
}
export async function warmInternal(root: string): Promise<Warmth | null> {
  const at = mountOf(root)
  if (!at) return null
  const { space } = await import('../web/space-cache')
  await space.fill(at.web)
  return space.warmth()
}
