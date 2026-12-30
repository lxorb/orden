import { PAD_NOTE } from '../../platform/src/api'
import { scratchpad } from './pad'
import { shownName, quietly } from '../../platform/src/api'
import type { Hit, Matcher } from '@orden/scan/search/match'

export async function scratchpadHits(matcher: Matcher, most: number): Promise<Hit[]> {
  const path = await scratchpad.where().catch(quietly)
  const body = path === undefined ? '' : await scratchpad.text()
  if (path === undefined || !body.trim()) return []
  const name = shownName(PAD_NOTE)
  return matcher.hits({ path, relative: name, name, body }, most)
}
