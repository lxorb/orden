import type { Query } from '@orden/scan/search/query'
import type { ItemMeta, MetaPatch } from '@orden/sync-core'
import { type Change, changeOf, type Edit } from '@orden/scan/search/replace'
import { amend, isString, relativeTo, samePath, stored } from '../../platform/src/api'
import { type HoldsNotes, noteText, replaceInNotes } from './note-text'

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
  done: string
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
function beingWritten(ws: HoldsNotes, path: string): boolean {
  const open = ws.documentAt(path)
  return open !== null && (open.dirty || open.revision > 0 || open.shared !== null)
}
async function readable(root: string, how: Rewrite): Promise<((path: string) => boolean) | null> {
  const { keptAway } = await import('../../away/src/api')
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
  if (spacesDone(how).some((one) => samePath(one, root))) return 0
  await new Promise((go) => setTimeout(go, waits))
  if (!samePath(ws.activeSpace?.root, root)) return 0
  if (signedIn()) {
    if (!ws.itemMeta.describes(root)) return 0
    await ws.itemMeta.fromEngine(root)
  }
  if (rewrittenBefore(ws, root, how)) {
    markDone(how, root)
    return 0
  }
  const reads = await readable(root, how)
  if (!reads) return 0
  const changes: Change[] = []
  let first: string | null = null
  for (const note of ws.notes) {
    if (!samePath(ws.activeSpace?.root, root)) return 0
    if (beingWritten(ws, note.path)) continue
    if (!reads(note.path)) {
      first ??= note.path
      continue
    }
    const before = await noteText(ws, note.path)
    if (before === null) continue
    first ??= note.path
    const edits = await how.edits(note.path, before)
    if (edits.length) changes.push(changeOf(note.path, before, edits))
  }
  if (rewrittenBefore(ws, root, how)) {
    markDone(how, root)
    return 0
  }
  const untouched = changes.filter((change) => !beingWritten(ws, change.path))
  const written = untouched.length ? await replaceInNotes(ws, untouched, { undoable: false, throughLocks: true }) : 0
  const marked = untouched.length ? untouched.map((change) => change.path) : first ? [first] : []
  if (marked.length) {
    ws.itemMeta.setMany(
      root,
      Object.fromEntries(marked.map((path) => [relativeTo(root, path), { [how.key]: REWRITTEN }])),
    )
  }
  markDone(how, root)
  return written
}
export const keepSetextMarked = (ws: HoldsNotes & MarksNotes, root: string): void => keepMarked(ws, root, SETEXT)
export function keepMarked(ws: HoldsNotes & MarksNotes, root: string, how: Rewrite): void {
  if (!spacesDone(how).some((one) => samePath(one, root))) return
  if (!samePath(ws.activeSpace?.root, root) || !ws.itemMeta.describes(root)) return
  if (rewrittenBefore(ws, root, how)) return
  const first = ws.notes[0]
  if (!first) return
  ws.itemMeta.setMany(root, { [relativeTo(root, first.path)]: { [how.key]: REWRITTEN } })
}
