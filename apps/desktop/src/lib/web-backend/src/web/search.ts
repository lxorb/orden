import { type Ended, endedAs, type Query } from '@orden/scan/search/query'
import { type Found, walkSearch } from '@orden/scan/search/walk'
import type { Reads } from './reads'
import { space } from './space-cache'

export async function searchRows(
  reads: Reads,
  base: string,
  query: Query,
  terms: readonly string[],
  limit: number,
  onFound: (found: Found) => void,
  excluded: readonly string[] = [],
  goesOn: (relative: string) => boolean = () => true,
): Promise<Ended> {
  let read: Ended = 'whole'
  const each = async (visit: Parameters<typeof space.each>[2]) => {
    read = await space.each(reads, base, (note) => goesOn(note.relative) && visit(note))
  }
  return endedAs(await walkSearch(each, query, terms, limit, onFound, excluded), read)
}
