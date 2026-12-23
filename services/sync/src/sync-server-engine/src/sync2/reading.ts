import { indexed } from '@orden/scan/indexed'
import type { SearchNote } from '@orden/scan/search/match'
import { endedAs } from '@orden/scan/search/query'
import { walkSearch } from '@orden/scan/search/walk'
import type { FoundHit, FoundLoose, IndexItem, SearchAnswer, SearchRequest } from '@orden/scan/wire'
import { type Env, keptFrom, sha256 } from '../../../sync-server/src/api'
import { noteText } from '../text'

const MOST_READ = 8 * 1024 * 1024
const SEARCH_PAGE = 200
const MOST_HITS = 2500
const AT_ONCE = 6
interface Row {
  id: string
  path: string
  kind: string
  hash: string
  seq: number
  doc_seq: number | null
  updated_at: number
}
async function wordsOf(
  env: Env,
  spaceId: string,
  rows: readonly Row[],
  most: number,
): Promise<{ words: { row: Row; text: string }[]; through: number }> {
  const words: { row: Row; text: string }[] = []
  let read = 0
  let through = 0
  while (through < rows.length && read < most) {
    const some = rows.slice(through, through + AT_ONCE)
    const texts = await Promise.all(some.map((row) => noteText(env, spaceId, row)))
    for (const [index, row] of some.entries()) {
      const text = texts[index] ?? ''
      if ((await sha256(text)) !== row.hash) continue
      words.push({ row, text })
      read += text.length
    }
    through += some.length
  }
  return { words, through }
}
function hidden(path: string): boolean {
  return path.split('/').some((part) => part.startsWith('.'))
}
export async function indexItems(
  env: Env,
  spaceId: string,
  ids: readonly string[],
  viewer: string,
): Promise<IndexItem[]> {
  const { results } = await env.DB.prepare(
    `select id, path, kind, hash, seq, doc_seq, updated_at from notes
      where id in (select value from json_each(?1)) and +space_id = ?2 and deleted = 0
        and not ${keptFrom('notes', '?3')}`,
  )
    .bind(JSON.stringify([...new Set(ids)]), spaceId, viewer)
    .all<Row>()
  const items: IndexItem[] = []
  const found = new Set(results.map((row) => row.id))
  for (const id of new Set(ids)) if (!found.has(id)) items.push({ id, refused: 'gone' })
  const rows = results.filter((row) => row.kind !== 'file')
  for (const row of results) {
    if (row.kind === 'file') items.push({ id: row.id, docSeq: row.doc_seq ?? row.seq, scan: null })
  }
  for (const { row, text } of (await wordsOf(env, spaceId, rows, MOST_READ)).words) {
    const stamp = { size: text.length, mtime: row.updated_at, ctime: row.updated_at }
    items.push({ id: row.id, docSeq: row.doc_seq ?? row.seq, scan: indexed(row.path, text, stamp) })
  }
  return items
}
export async function searchPage(env: Env, spaceId: string, request: SearchRequest): Promise<SearchAnswer> {
  const { results } = await env.DB.prepare(
    `select id, path, kind, hash, seq, doc_seq, updated_at from notes
      where space_id = ? and deleted = 0 and kind = 'note' and id > ? order by id limit ?`,
  )
    .bind(spaceId, request.after ?? '', SEARCH_PAGE)
    .all<Row>()
  const skipped = new Set(request.skip ?? [])
  const asked = results.filter(
    (row) => !skipped.has(row.id) && !hidden(row.path) && /\.(md|markdown|mdown|mkd)$/i.test(row.path),
  )
  const { words: read, through } = await wordsOf(env, spaceId, asked, MOST_READ)
  const after =
    through < asked.length
      ? (asked[through - 1]?.id ?? null)
      : results.length < SEARCH_PAGE
        ? null
        : (results.at(-1)?.id ?? null)
  const ids = new Map<SearchNote, string>()
  const notes = read.map(({ row, text }) => {
    const note: SearchNote = {
      path: row.path,
      relative: row.path,
      name: row.path.split('/').pop() ?? row.path,
      body: text,
    }
    ids.set(note, row.id)
    return note
  })
  const byPath = new Map(notes.map((note) => [note.path, ids.get(note) ?? '']))
  const hits: FoundHit[] = []
  const loose: FoundLoose[] = []
  let answered = 0
  const ended = await walkSearch(
    (visit) => {
      for (const note of notes) {
        if (hits.length >= MOST_HITS || !visit(note)) break
        answered += 1
      }
      return Promise.resolve()
    },
    request.query,
    request.terms,
    Math.min(request.limit, 2 * MOST_HITS),
    (found) => {
      for (const hit of found.hits) hits.push({ ...hit, id: byPath.get(hit.path) ?? '' })
      for (const hit of found.loose) loose.push({ ...hit, id: byPath.get(hit.path) ?? '' })
    },
    request.excluded ?? [],
  )
  return {
    hits,
    loose,
    after: answered < read.length ? (read[answered - 1]?.row.id ?? null) : after,
    ended: endedAs(ended, read.length < through ? 'unread' : 'whole'),
  }
}
