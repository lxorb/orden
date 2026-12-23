import { protection } from '../../protect/src/api'
import { keptAway } from '../../away/src/api'
import { internal, invoke, isNative, waited } from '../../platform/src/api'
import { isChatTarget } from '@orden/markdown/links'
import { searchInternal, searchInWorker } from '../../web-backend/src/api'
import type { FuzzyHit } from '@orden/scan/search/fuzzy'
import type { Hit } from '@orden/scan/search/match'
import { type Answer, answerOf, type Ended, endedAs, type Query } from '@orden/scan/search/query'

const HITS = 'orden://search-hits'
export interface Found {
  hits: Hit[]
  loose: FuzzyHit[]
}
const PAPERS = 20
let asked = 0
let page: string | null = null
export async function searchSpace(
  root: string,
  query: Query,
  terms: string[],
  limit: number,
  onFound: (found: Found) => void,
  excluded: readonly string[] = [],
  endsEarlier = false,
): Promise<Ended> {
  const shut = protection.shutIn(root)
  if (shut === null) return 'whole'
  if (shut.length) excluded = [...excluded, ...shut]
  const told = onFound
  const shown = (one: { path: string }) => !isChatTarget(one.path) && (!shut.length || !protection.locked(one.path))
  onFound = (found) => told({ hits: found.hits.filter(shown), loose: found.loose.filter(shown) })
  const { papersFor, searchPapers } = await (await import('../../pdf/src/api')).papers()
  await papersFor(root)
  const { Matcher } = await import('@orden/scan/search/match')
  const matcher = new Matcher(query)
  const papers = searchPapers(root, matcher, PAPERS, excluded)
  if (papers.length) onFound({ hits: papers, loose: [] })
  return endedAs(matcher.ended, await searchNotes(root, query, terms, limit, onFound, excluded, endsEarlier))
}
export async function searched(
  root: string,
  query: Query,
  most: number,
  excluded: readonly string[],
  within?: number,
): Promise<Answer> {
  const hits: Hit[] = []
  const all = searchSpace(root, query, [], most, (found) => void hits.push(...found.hits), excluded)
  const late = within === undefined ? [] : [waited(within).then((): Ended => 'unread')]
  const ended = await Promise.race([all.catch((): Ended => 'unread'), ...late])
  return answerOf(ended, [...hits])
}
async function searchNotes(
  root: string,
  query: Query,
  terms: string[],
  limit: number,
  onFound: (found: Found) => void,
  excluded: readonly string[],
  endsEarlier: boolean,
): Promise<Ended> {
  if (!isNative) {
    let found = 0
    const loose: FuzzyHit[] = []
    const gathered = (batch: Found) => {
      found += batch.hits.length
      loose.push(...batch.loose)
      if (batch.hits.length) onFound({ hits: batch.hits, loose: [] })
    }
    const here = await searchInWorker(root, query, terms, limit, gathered, excluded)
    const away = await keptAway.search(root, query, terms, limit - found, gathered, excluded)
    const guesses = loose.sort((one, other) => other.score - one.score).slice(0, limit)
    if (guesses.length) onFound({ hits: [], loose: guesses })
    return endedAs(here, away)
  }
  const ended = internal.routed ? await searchInternal(root, query, terms, limit, onFound, excluded) : null
  if (ended) return ended
  const { searchBacktracksWildly } = await import('@orden/markdown/pattern-cost')
  const { compiled } = await import('@orden/scan/search/match')
  const judged = judging(searchBacktracksWildly, (source) => compiled(source, '') !== null)
  const id = ++asked
  const lane = endsEarlier ? (page ??= crypto.randomUUID()) : null
  const { hearHere } = await import('../../windows/src/api')
  let told = 0
  const stop = await hearHere<{ id: number; hits: Hit[] }>(HITS, ({ payload }) => {
    if (payload.id !== id) return
    told += payload.hits.length
    onFound({ hits: payload.hits, loose: [] })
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
    onFound({ hits: answer.hits.slice(told), loose: answer.loose })
    return answer.ended
  } finally {
    stop()
  }
}
function judging(wild: (source: string, fold: boolean) => boolean, reads: (source: string) => boolean) {
  const judged = (query: Query): Query => {
    switch (query.kind) {
      case 'all':
      case 'any':
        return { ...query, of: query.of.map(judged) }
      case 'not':
      case 'scope':
        return { ...query, of: judged(query.of) }
      case 'regex':
        if (wild(query.source, query.fold)) return { ...query, refused: true }
        return reads(query.source) ? query : { kind: 'any', of: [] }
      case 'text':
      case 'content':
      case 'path':
      case 'file':
      case 'tag':
      case 'property':
        return query
    }
  }
  return judged
}
