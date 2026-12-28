import type { Query } from '@orden/scan/search/query'
import type { ItemMeta, MetaPatch } from '@orden/sync-core'
import { type Change, changeOf, type Edit } from '@orden/scan/search/replace'
import { keptAway } from '../../away/src/api'
import { amend, isString, relativeTo, samePath, stored, type StoredKey } from '../../platform/src/api'
import { type HoldsNotes, noteText } from './note-text'
import { beingWritten, carriedOut, owedIn } from './unasked'

export const SETEXT_GONE = 'orden:setext-gone'
export const SETEXT_KEY = 'setext'
const REWRITTEN = 'gone'
const AFTER_THE_LAUNCH = 30_000
const UNDERLINED: Query = {
  kind: 'regex',
  source: '\\S[ \\t]*\\r?\\n[ \\t>]*(?:[-*+]|\\d+[.)])?[ \\t]*(?:=+|-+)[ \\t]*(?:\\r?\\n|$)',
  fold: false,
}
const MOST_UNDERLINED = 100_000
export interface Rewrite {
  done: StoredKey
  key: string
  query: Query
  edits(path: string, before: string): Promise<Edit[]>
}
const SETEXT: Rewrite = {
  done: SETEXT_GONE,
  key: SETEXT_KEY,
  query: UNDERLINED,
  edits: (_path, before) => import('@orden/editor/setext').then(({ setextEdits }) => setextEdits(before)),
}
export interface MarksNotes {
  readonly itemMeta: {
    describes(root: string): boolean
    fromEngine(root: string): Promise<void>
    itemsOf(root: string): Readonly<Record<string, ItemMeta>>
    setMany(root: string, patches: Readonly<Record<string, MetaPatch>>): void
  }
}
const rootsIn = (said: unknown): string[] => (Array.isArray(said) ? said.filter(isString) : [])
const spacesDone = (how: Rewrite): string[] => rootsIn(stored(how.done))
function markDone(how: Rewrite, root: string) {
  amend(how.done, (was) => [...rootsIn(was()), root])
}
async function readable(root: string, how: Rewrite): Promise<((path: string) => boolean) | null> {
  if (!keptAway.under(root).length) return () => true
  const underlined = new Set<string>()
  const ended = await keptAway.search(root, how.query, [], MOST_UNDERLINED, (found) => {
    for (const hit of found.hits) {
      const away = keptAway.at(hit.path)
      if (away) underlined.add(away.id)
    }
  })
  if (ended !== 'whole') return null
  return (path) => {
    const away = keptAway.at(path)
    return away === null || underlined.has(away.id)
  }
}
function rewrittenBefore(ws: MarksNotes, root: string, how: Rewrite): boolean {
  return Object.values(ws.itemMeta.itemsOf(root)).some((meta) => how.key in meta)
}
export const dropSetext = (
  ws: HoldsNotes & MarksNotes,
  root: string,
  signedIn: () => boolean,
  waits = AFTER_THE_LAUNCH,
) => rewriteOnce(ws, root, signedIn, SETEXT, waits)
export async function rewriteOnce(
  ws: HoldsNotes & MarksNotes,
  root: string,
  signedIn: () => boolean,
  how: Rewrite,
  waits = AFTER_THE_LAUNCH,
): Promise<number> {
  const isDone = () => spacesDone(how).some((one) => samePath(one, root))
  if (isDone() && !owedIn(how.key, root).length) return 0
  await new Promise((go) => setTimeout(go, waits))
  if (!samePath(ws.activeSpace?.root, root)) return 0
  if (signedIn()) {
    if (!ws.itemMeta.describes(root)) return 0
    await ws.itemMeta.fromEngine(root)
  }
  const done = isDone()
  const owed = owedIn(how.key, root)
  if (!done && rewrittenBefore(ws, root, how)) {
    markDone(how, root)
    return 0
  }
  const reads = done ? () => true : await readable(root, how)
  if (!reads) return 0
  const changes: Change[] = []
  const unread: string[] = []
  const read = (done ? owed : ws.notes.map((note) => note.path)).filter(reads)
  await keptAway.bringAhead(read)
  for (const path of read) {
    if (!samePath(ws.activeSpace?.root, root)) return 0
    if (!done && beingWritten(ws, path)) continue
    const before = await noteText(ws, path)
    if (before === null) {
      if (done && ws.notes.some((note) => samePath(note.path, path))) unread.push(path)
      continue
    }
    const edits = await how.edits(path, before)
    if (edits.length) changes.push(changeOf(path, before, edits))
  }
  if (!done && rewrittenBefore(ws, root, how)) {
    markDone(how, root)
    return 0
  }
  return carriedOut(ws, root, how.key, changes, unread, () => {
    if (done) return
    mark(ws, root, how, changes.length ? changes : ws.notes.slice(0, 1))
    markDone(how, root)
  })
}
function mark(ws: MarksNotes, root: string, how: Rewrite, notes: readonly { path: string }[]) {
  const marks = notes.map(({ path }): [string, MetaPatch] => [relativeTo(root, path), { [how.key]: REWRITTEN }])
  if (marks.length) ws.itemMeta.setMany(root, Object.fromEntries(marks))
}
export const keepSetextMarked = (ws: HoldsNotes & MarksNotes, root: string): void => keepMarked(ws, root, SETEXT)
export function keepMarked(ws: HoldsNotes & MarksNotes, root: string, how: Rewrite): void {
  if (!spacesDone(how).some((one) => samePath(one, root))) return
  if (!samePath(ws.activeSpace?.root, root) || !ws.itemMeta.describes(root)) return
  if (rewrittenBefore(ws, root, how)) return
  mark(ws, root, how, ws.notes.slice(0, 1))
}
