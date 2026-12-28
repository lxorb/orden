import { protection } from '../../protect/src/api'
import { keptAway } from '../../away/src/api'
import { isNative, waited, quietly } from '../../platform/src/api'
import { isChatTarget } from '@orden/markdown/links'
import { searchHere, searchInWorker } from '../../web-backend/src/api'
import type { FuzzyHit } from '@orden/scan/search/fuzzy'
import type { Hit } from '@orden/scan/search/match'
import { type Answer, answerOf, type Ended, endedAs, type Query } from '@orden/scan/search/query'
import type { Found } from '@orden/scan/search/walk'

const PAPERS = 20
let latest = 0
type Hear = (found: Found) => void
interface Search {
  root: string
  query: Query
  terms: string[]
  limit: number
  excluded: readonly string[]
  endsEarlier?: boolean
}
export async function searchSpace(search: Search, hear: Hear): Promise<Ended> {
  const { root, query } = search
  const shut = protection.shutIn(root)
  if (shut === null) return 'whole'
  const excluded = [...search.excluded, ...shut]
  const shown = ({ path }: { path: string }) => !isChatTarget(path) && !protection.locked(path)
  const tell: Hear = ({ hits, loose }) => hear({ hits: hits.filter(shown), loose: loose.filter(shown) })
  const { papersFor, searchPapers } = await (await import('../../pdf/src/api')).papers()
  await papersFor(root)
  const { Matcher } = await import('@orden/scan/search/match')
  const matcher = new Matcher(query)
  tell({ hits: searchPapers(root, matcher, PAPERS, excluded), loose: [] })
  return endedAs(matcher.ended, await (isNative ? onDisk : inBrowser)({ ...search, excluded }, tell))
}
export async function searched(
  root: string,
  query: Query,
  limit: number,
  excluded: readonly string[],
  within?: number,
): Promise<Answer> {
  const hits: Hit[] = []
  const all = searchSpace({ root, query, terms: [], limit, excluded }, (found) => void hits.push(...found.hits))
  const late = within === undefined ? [] : [waited(within).then((): Ended => 'unread')]
  const ended = await Promise.race([all.catch(quietly), ...late])
  return answerOf(ended ?? 'unread', [...hits])
}
async function inBrowser({ root, query, terms, limit, excluded }: Search, tell: Hear): Promise<Ended> {
  let found = 0
  const guesses: FuzzyHit[] = []
  const gathered: Hear = ({ hits, loose }) => {
    found += hits.length
    guesses.push(...loose)
    tell({ hits, loose: [] })
  }
  const here = await searchInWorker(root, query, terms, limit, gathered, excluded)
  const away = await keptAway.search(root, query, terms, limit - found, gathered, excluded)
  tell({ hits: [], loose: guesses.sort((one, other) => other.score - one.score).slice(0, limit) })
  return endedAs(here, away)
}
function onDisk({ root, query, terms, limit, excluded, endsEarlier }: Search, tell: Hear): Promise<Ended> {
  const mine = endsEarlier ? ++latest : 0
  return searchHere(root, query, terms, limit, tell, excluded, () => !endsEarlier || mine === latest)
}
