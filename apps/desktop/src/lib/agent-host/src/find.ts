import type { AgentAnswer } from '../../automation/src/api'
import { seen } from '../../reader-verbs/src/api'
import type { Hit } from '@orden/scan/search/match'
import { type Ended, endedAs, parseQuery, UNFINISHED } from '@orden/scan/search/query'
import { searched } from '../../search/src/api'
import { notePath, relativeTo } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import {
  type Call,
  count,
  done,
  maybe,
  need,
  short,
  judged,
  onDisk,
  type Place,
  placeFor,
  placeOf,
  reachable,
  Refused,
  sharedSource,
} from '../../agent-verbs/src/api'
import { links } from '../../link-index/src/api'

const MATCHES = 50
const MOST_MATCHES = 500
const LONGEST = 200
interface Row {
  space: string
  path: string
  line: number
  text: string
}
function rowOf(place: Place, hit: Hit): Row {
  return {
    space: place.space.name,
    path: relativeTo(place.space.root, hit.path),
    line: hit.line + 1,
    text: hit.text.trim().slice(0, LONGEST),
  }
}
async function hitsIn(place: Place, query: string, most: number): Promise<{ found: Row[]; ended: Ended }> {
  const root = place.space.root
  const answer = await searched(root, parseQuery(query), most, workspace.leftOutOf(root))
  const hits = answer.ended === 'whole' ? answer.hits : answer.some
  const found = hits.filter((hit) => seen(hit.path)).slice(0, most)
  return { found: found.map((hit) => rowOf(place, hit)), ended: answer.ended }
}
export async function searchNotes(call: Call): Promise<AgentAnswer> {
  const query = short('query', need(call, 'query'))
  const named = maybe(call, 'space')
  const most = count(call, 'limit', MATCHES, MOST_MATCHES)
  const places =
    named === null
      ? reachable(call).map((space) => ({ space, open: space.id === workspace.activeSpace?.id }))
      : [placeFor(call, named)]
  const rows: (Row | string)[] = []
  let marked: string | null = null
  let end: Ended = 'whole'
  for (const place of places) {
    if (rows.length >= most) break
    const { found, ended } = await hitsIn(place, query, most - rows.length)
    rows.push(...found)
    end = endedAs(end, ended)
    if (found.length) marked ??= sharedSource(place)
  }
  const unfinished = UNFINISHED[end]
  if (unfinished === null) return done(rows, marked)
  if (!rows.length) throw new Refused(end === 'slow' ? 'bad_arguments' : 'failed', unfinished)
  return done([...rows, unfinished], marked)
}
export async function listBacklinks(call: Call): Promise<AgentAnswer> {
  const place = placeOf(call)
  const asked = judged(need(call, 'path'))
  const relative = notePath(asked) ?? asked
  const index = await links.readOf(place.space.root)
  const rows = index
    .backlinks(onDisk(place, relative))
    .filter((one) => seen(onDisk(place, one.path)))
    .map((one) => ({
      path: one.path,
      line: one.line + 1,
      text: one.text.trim().slice(0, LONGEST),
    }))
  return done(rows, rows.length ? sharedSource(place) : null)
}
