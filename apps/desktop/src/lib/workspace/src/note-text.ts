import { keptAway } from '../../away/src/api'
import { canWriteAt, canWriteWordsAt } from '../../sharing/src/api'
import { type Cause, type Entry, SomeUnwritten } from '@orden/contracts'
import { todayOf } from '@orden/markdown/days'
import { oneEdit } from '@orden/markdown/edits'
import { rowsOf } from '@orden/markdown/links'
import { isTagName } from '@orden/markdown/tags'
import { taskAt } from '@orden/markdown/tasks'
import { lineStarts } from '@orden/scan/search/lines'
import {
  abreast,
  asked,
  isMarkdownPath,
  log,
  look,
  nameOf,
  readText,
  shownName,
  withinSpace,
} from '../../platform/src/api'
import { type Change, changeOf } from '@orden/scan/search/replace'
import { changeText, type HoldsOpen, type Make, unwritten } from '../../file-writes/src/api'
import type { Space } from './workspace.svelte'
import type { NoteDoc } from '../../documents/src/api'
import { type FileAction, type FileActions, newCause } from '../../file-undo/src/api'
import { links } from '../../link-index/src/api'

export interface HoldsNotes extends HoldsOpen {
  readonly activeSpace: Space | null
  readonly notes: Entry[]
  readonly documents: NoteDoc[]
  readonly undone: FileActions
  loadTree(): Promise<void>
}
export const carvable = (path: string): boolean => isMarkdownPath(path) && canWriteAt(path)
export const mergeable = (root: string | null, path: string): boolean =>
  root !== null && withinSpace(root, path) !== null && carvable(path)
export async function retagNotes(ws: HoldsNotes, from: string, to: string | null): Promise<number> {
  if (to !== null && !isTagName(to)) return 0
  const { tagChanges } = await import('./tag-edits')
  const wears = await links.wearing(from)
  const paths = ws.notes.map((one) => one.path).filter((path) => wears(path) || ws.documentAt(path))
  await keptAway.bringAhead(paths)
  const words = async (path: string) => (await noteText(ws, path)) ?? ((await look(path)).kind === 'gone' ? '' : null)
  const changes = await tagChanges(paths, from, to, words)
  return replaceInNotes(ws, changes)
}
export async function noteText(ws: HoldsNotes, path: string): Promise<string | null> {
  const open = ws.documentAt(path)
  if (open) return open.text
  return readText(path)
}
export async function toggleTaskAt(ws: HoldsNotes, path: string, asked: number, hash?: string): Promise<boolean> {
  const { lineOfTask, tick } = await import('@orden/bases')
  const make: Make = (now) => {
    const starts = lineStarts(now)
    const found = hash === undefined ? null : lineOfTask(now, { line: asked, hash })
    const line = hash === undefined ? asked : starts.lastIndexOf(found?.from ?? -1)
    const from = starts[line]
    if (from === undefined || rowsOf(now)[line]?.code) return null
    const next = starts[line + 1]
    if (!taskAt(now.slice(from, next === undefined ? now.length : next - 1))) return null
    const edits = tick(now, line, todayOf())
    return edits.length ? edits : null
  }
  return (await replaceInNotes(ws, [{ path, make }])) > 0
}
export async function writeNoteText(ws: HoldsNotes, path: string, before: string, after: string): Promise<boolean> {
  const edit = oneEdit(before, after)
  if (!edit) return true
  return (await replaceInNotes(ws, [changeOf(path, before, [edit])], { anyFile: true })) > 0
}
type Undone = Extract<FileAction, { kind: 'replace' }>['notes'][number]
export interface Keeping {
  snapshot?: boolean
  undoable?: boolean
  cause?: Cause
  anyFile?: boolean
  throughLocks?: boolean
}
type Changes = readonly (Change | { path: string; make: Make })[]
const MOST_NAMED = 5
export function notWritten(left: readonly string[]): string {
  const names = left.map((path) => shownName(nameOf(path)))
  const which = names.length > MOST_NAMED ? `${names.length} notes` : names.join(', ')
  return `${which} could not be written.`
}
export async function replaceInNotes(ws: HoldsNotes, changes: Changes, keeping: Keeping = {}): Promise<number> {
  const { several, written, left } = await writeAll(ws, changes, keeping, true)
  if (several && left.length) {
    throw new SomeUnwritten(notWritten(left))
  }
  return written
}
export const writeUnasked = (ws: HoldsNotes, changes: Changes, keeping: Keeping = {}) =>
  writeAll(ws, changes, { undoable: false, ...keeping }, false)
async function writeAll(ws: HoldsNotes, changes: Changes, keeping: Keeping, person: boolean) {
  const nothing = { several: false, written: 0, left: [] as string[], owed: [] as string[] }
  const notes = keeping.anyFile === true ? changes : changes.filter((one) => isMarkdownPath(one.path))
  if (!notes.length) return nothing
  const { protection } = await import('../../protect/src/api')
  const writable = notes.filter(
    (change) => canWriteWordsAt(change.path) && (keeping.throughLocks === true || !protection.locked(change.path)),
  )
  if (!writable.length) return nothing
  const several = writable.length > 1
  const cause = keeping.undoable === false ? undefined : (keeping.cause ?? newCause())
  const left: string[] = []
  const owed: string[] = []
  const missed = (path: string, why: string): null => {
    log('warn', `${path} was not written: ${why}`)
    left.push(path)
    return null
  }
  const wrote = await abreast(writable, async (one) => {
    const { path } = one
    const make: Make = 'make' in one ? one.make : (_now, past) => past(one.before, one.edits)
    const writing = () => changeText(ws, path, make, { keep: keeping.snapshot !== false, cause }).catch(unwritten)
    const wrote = await (person && !several
      ? asked(writing)
      : writing().catch((error: unknown) => missed(path, String(error))))
    if (wrote?.kind === 'left' && 'edits' in one) missed(path, 'it says something else now')
    if (wrote && wrote.kind !== 'written' && wrote.kind !== 'left') owed.push(path)
    if (!wrote || wrote.kind === 'left' || wrote.kind === 'gone') return []
    return wrote.before !== wrote.after || 'make' in one
      ? { path, content: wrote.before, after: wrote.after, edits: wrote.back }
      : { path, content: one.before, after: one.after, edits: one.back }
  })
  const done: Undone[] = wrote.flat()
  if (!done.length) return { several, written: 0, left, owed }
  if (cause) ws.undone.recordFor(cause.act, { kind: 'replace', notes: done })
  await ws.loadTree()
  const { sync } = await import('../../sync-store/src/api')
  sync.nudge({ paths: done.map((one) => one.path) })
  return { several, written: done.length, left, owed }
}
