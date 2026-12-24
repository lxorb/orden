import { canWriteAt } from '../../sharing/src/api'
import { type Entry, SomeUnwritten } from '@orden/contracts'
import { oneEdit } from '@orden/markdown/edits'
import { CodeBlocks, WORDS } from '@orden/markdown/fences'
import { isTagName } from '@orden/markdown/tags'
import { taskAt } from '@orden/markdown/tasks'
import { lineStarts } from '@orden/scan/search/lines'
import { asked, isMarkdownPath, log, look, nameOf, readText, shownName, withinSpace } from '../../platform/src/api'
import { type Change, changeOf } from '@orden/scan/search/replace'
import { changeText, type HoldsOpen, type Make, unwritten } from '../../file-writes/src/api'
import type { Space } from './workspace.svelte'
import type { NoteDoc } from '../../documents/src/api'
import type { FileAction, FileActions } from '../../file-undo/src/api'
import { links } from '../../link-index/src/api'

export interface HoldsNotes extends HoldsOpen {
  readonly activeSpace: Space | null
  readonly notes: Entry[]
  readonly documents: NoteDoc[]
  readonly undone: FileActions
  loadTree(): Promise<void>
}
export function mergeable(root: string | null, path: string, writable: (path: string) => boolean): boolean {
  return root !== null && isMarkdownPath(path) && withinSpace(root, path) !== null && writable(path)
}
export function carvable(path: string, writable: (path: string) => boolean): boolean {
  return isMarkdownPath(path) && writable(path)
}
export async function retagNotes(ws: HoldsNotes, from: string, to: string | null): Promise<number> {
  if (to !== null && !isTagName(to)) return 0
  const { tagChanges } = await import('./tag-edits')
  const wears = await links.wearing(from)
  const paths = ws.notes.map((one) => one.path).filter((path) => wears(path) || ws.documentAt(path))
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
  const [{ lineOfTask }, { tick, todayOf }] = await Promise.all([
    import('@orden/bases'),
    import('@orden/bases/occurrence'),
  ])
  const make: Make = (now) => {
    const starts = lineStarts(now)
    const found = hash === undefined ? null : lineOfTask(now, { line: asked, hash })
    const line = hash === undefined ? asked : starts.lastIndexOf(found?.from ?? -1)
    const from = starts[line]
    if (from === undefined || inFence(now, line)) return null
    const next = starts[line + 1]
    if (!taskAt(now.slice(from, next === undefined ? now.length : next - 1))) return null
    const edits = tick(now, line, todayOf())
    return edits.length ? edits : null
  }
  return (await replaceInNotes(ws, [{ path, make }])) > 0
}
function inFence(text: string, line: number): boolean {
  const rows = text.split('\n')
  const code = new CodeBlocks()
  for (const row of rows.slice(0, line)) code.line(row)
  return code.line(rows[line] ?? '') !== WORDS
}
export async function writeNoteText(
  ws: HoldsNotes,
  path: string,
  before: string,
  after: string,
  keeping: Keeping = {},
): Promise<boolean> {
  const edit = oneEdit(before, after)
  if (!edit) return true
  return (await replaceInNotes(ws, [changeOf(path, before, [edit])], { ...keeping, anyFile: true })) > 0
}
type Undone = Extract<FileAction, { kind: 'replace' }>['notes'][number]
export interface Keeping {
  snapshot?: boolean
  undoable?: boolean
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
    (change) => canWriteAt(change.path) && (keeping.throughLocks === true || !protection.locked(change.path)),
  )
  if (!writable.length) return nothing
  const several = writable.length > 1
  const done: Undone[] = []
  const left: string[] = []
  const owed: string[] = []
  const missed = (path: string, why: string): null => {
    log('warn', `${path} was not written: ${why}`)
    left.push(path)
    return null
  }
  for (const one of writable) {
    const { path } = one
    const make: Make = 'make' in one ? one.make : (_now, past) => past(one.before, one.edits)
    const writing = () => changeText(ws, path, make, { keep: keeping.snapshot !== false }).catch(unwritten)
    const wrote = await (person && !several
      ? asked(writing)
      : writing().catch((error: unknown) => missed(path, String(error))))
    if (wrote?.kind === 'left' && 'edits' in one) missed(path, 'it says something else now')
    if (wrote && wrote.kind !== 'written' && wrote.kind !== 'left') owed.push(path)
    if (!wrote || wrote.kind === 'left' || wrote.kind === 'gone') continue
    if (wrote.before !== wrote.after || 'make' in one)
      done.push({ path, content: wrote.before, after: wrote.after, edits: wrote.back })
    else done.push({ path, content: one.before, after: one.after, edits: one.back })
  }
  if (!done.length) return { several, written: 0, left, owed }
  if (keeping.undoable !== false) ws.undone.record({ kind: 'replace', notes: done })
  await ws.loadTree()
  const { sync } = await import('../../sync-store/src/api')
  sync.nudge()
  return { several, written: done.length, left, owed }
}
