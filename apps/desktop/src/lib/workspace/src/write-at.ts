import type { Saved } from '@orden/contracts'
import { oneEdit } from '@orden/markdown/edits'
import { readText, samePath } from '../../platform/src/api'
import { type NoteDoc, unixLines } from '../../documents/src/api'
import { writeFile } from '../../file-writes/src/api'

export interface WritesAt {
  documentAt(path: string): NoteDoc | null
  saveNow(note: NoteDoc, path: string): Promise<Saved>
}
export interface WroteAt {
  kind: Saved['kind'] | 'changed'
  before: string
  after: string
  why: string
}
export const alreadySays = (now: string, words: string): boolean => unixLines(now) === unixLines(words)
export async function writeAt(
  ws: WritesAt,
  path: string,
  was: string,
  words: string,
  how: { only?: boolean; at?: string } = {},
): Promise<WroteAt> {
  const open = ws.documentAt(how.at ?? path)
  if (!open) {
    const now = how.only ? await readText(path) : was
    if (how.only && ws.documentAt(how.at ?? path)) return writeAt(ws, path, was, words, how)
    if (how.only && now !== null && alreadySays(now, words))
      return { kind: 'written', before: was, after: now, why: '' }
    if (now === null || unixLines(now) !== unixLines(was)) return { kind: 'changed', before: '', after: '', why: '' }
    await writeFile(path, words)
    return { kind: 'written', before: now, after: words, why: '' }
  }
  open.flush()
  const before = open.text
  const from = unixLines(was)
  if (how.only && before !== from) return { kind: 'changed', before, after: before, why: '' }
  const edit = oneEdit(from, unixLines(words))
  if (edit) open.take([edit], from)
  const after = open.text
  const saved = await ws.saveNow(open, path)
  return { kind: saved.kind, before, after, why: 'why' in saved ? saved.why : '' }
}
export function landed(wrote: WroteAt, path: string): boolean {
  if (wrote.kind === 'refused' || wrote.kind === 'gone') throw new Error(`${path} was not written: ${wrote.why}`)
  return wrote.kind !== 'changed'
}
export function undoOf(changes: readonly { path: string; before: string; after: string }[]) {
  const notes: { path: string; content: string; after: string }[] = []
  for (const one of changes) {
    const held = notes.find((note) => samePath(note.path, one.path))
    if (held) held.after = one.after
    else notes.push({ path: one.path, content: one.before, after: one.after })
  }
  const edits = notes.flatMap((note) => {
    const edit = oneEdit(note.after, note.content)
    return edit ? [{ ...note, edits: [edit] }] : []
  })
  return { kind: 'replace' as const, notes: edits }
}
