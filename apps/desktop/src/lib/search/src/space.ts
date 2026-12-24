import { protection } from '../../protect/src/api'
import { keptAway } from '../../away/src/api'
import { internal, invoke, isNative, waited, quietly } from '../../platform/src/api'
import { isChatTarget } from '@orden/markdown/links'
import { searchInternal, searchInWorker } from '../../web-backend/src/api'
import type { FuzzyHit } from '@orden/scan/search/fuzzy'
import type { Hit } from '@orden/scan/search/match'
import { type Answer, answerOf, type Ended, endedAs, type Query } from '@orden/scan/search/query'
import type { Found } from '@orden/scan/search/walk'

const HITS = 'orden://search-hits'
const PAPERS = 20
let asked = 0
let page: string | null = null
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
async function onDisk({ root, query, terms, limit, excluded, endsEarlier }: Search, tell: Hear): Promise<Ended> {
  const ended = internal.routed ? await searchInternal(root, query, terms, limit, tell, excluded) : null
  if (ended) return ended
  const id = ++asked
  const lane = endsEarlier ? (page ??= crypto.randomUUID()) : null
  const judged = await judging()
  const { hearHere } = await import('../../windows/src/api')
  let told = 0
  const stop = await hearHere<{ id: number; hits: Hit[] }>(HITS, ({ payload }) => {
    if (payload.id !== id) return
    told += payload.hits.length
    tell({ hits: payload.hits, loose: [] })
  })
  try {
    const answer = await invoke<Found & { ended: Ended }>('search_space', {
      root,
      query: judged(query),
      terms,
      limit,
      asked: { id, lane },
      excluded,
    })
    tell({ hits: answer.hits.slice(told), loose: answer.loose })
    return answer.ended
  } finally {
    stop()
  }
}
async function judging(): Promise<(query: Query) => Query> {
  const { searchBacktracksWildly } = await import('@orden/markdown/pattern-cost')
  const { compiled } = await import('@orden/scan/search/match')
  const judged = (query: Query): Query => {
    if (query.kind === 'all' || query.kind === 'any') return { ...query, of: query.of.map(judged) }
    if (query.kind === 'not' || query.kind === 'scope') return { ...query, of: judged(query.of) }
    if (query.kind !== 'regex') return query
    if (searchBacktracksWildly(query.source, query.fold)) return { ...query, refused: true }
    return compiled(query.source, '') ? query : { kind: 'any', of: [] }
  }
  return judged
}
