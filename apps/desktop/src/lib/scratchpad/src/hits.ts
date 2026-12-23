import { SCRATCHPAD } from './is.svelte'
import { scratchpad } from './pad'
import { shownName } from '../../platform/src/api'
import type { Hit, Matcher } from '@orden/scan/search/match'

export async function scratchpadHits(matcher: Matcher, most: number): Promise<Hit[]> {
  const path = await scratchpad.where().catch(() => null)
  const body = path === null ? '' : await scratchpad.text()
  if (path === null || !body.trim()) return []
  const name = shownName(SCRATCHPAD)
  return matcher.hits({ path, relative: name, name, body }, most)
}
