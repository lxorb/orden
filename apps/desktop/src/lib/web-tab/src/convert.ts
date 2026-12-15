import type { Entry } from '@orden/contracts'
import { links } from '../../link-index/src/api'
import {
  onDisk,
  shownName,
  folderOf,
  isMarkdownPath,
  nameOf,
  withoutExtension,
  invoke,
  joinPath,
  asked,
} from '../../platform/src/api'
import { type NoteDoc } from '../../documents/src/api'
import { writeFile, writeNewNote } from '../../file-writes/src/api'
import type { Space } from '../../workspace/src/api'
import type { Protection } from '../../protect/src/api'
import { keptBody, webTitleOf, webUrlOf } from './note'
import { sameSite } from '@orden/scan/settle'
import { readWebFile, writeShortcut } from '@orden/scan/shortcut'

export interface Converts {
  readonly notes: readonly Entry[]
  readonly activeSpace: Space | null
  readonly protection: Pick<Protection, 'copied'>
  rootHolding(path: string | null): string | null
  entryAt(path: string): Entry | null
  documentAt(path: string): NoteDoc | null
  freeNameOnDisk(dir: string, wanted: string): Promise<string>
  showEntry(entry: Entry): void
  freshEntry(path: string, isFolder: boolean): Entry
  fileGone(path: string, kind: 'file', back?: string): Promise<void>
  loadTree(): Promise<void>
  bin(path: string, isFolder: boolean): Promise<{ trashId?: string; back?: string } | null>
}
export async function asShortcut(ws: Converts, path: string): Promise<string | null> {
  if (ws.documentAt(path)) return null
  const text = await invoke<string>('read_note', { path }).catch(() => null)
  const url = webUrlOf(text)
  if (text === null || url === null) return null
  const title = webTitleOf(text) ?? shownName(nameOf(path))
  const written = writeShortcut(url, title, new Date())
  const shortcut = `${withoutExtension(path)}.url`
  const taken = ws.entryAt(shortcut) !== null || (await onDisk(shortcut))
  const there = taken ? await invoke<string>('read_note', { path: shortcut }).catch(() => null) : null
  const said = there === null ? null : readWebFile(shortcut, there)
  const already = said !== null && sameSite(said.home ?? said.url, url)
  const free = taken && !already ? await ws.freeNameOnDisk(folderOf(path), nameOf(shortcut)) : null
  const wanted = free === null ? shortcut : joinPath(folderOf(path), free)
  const target = already ? wanted : await asked(() => writeNewNote(wanted, written))
  if (target === null) return null
  if (!already) ws.showEntry(ws.freshEntry(target, false))
  ws.protection.copied(path, target, ws.rootHolding(path), ws.rootHolding(target))
  const kept = keptBody(text)
  if (kept === null) {
    const binned = await oldNoteGone(ws, path)
    if (binned) await ws.fileGone(path, 'file', binned.back)
  } else if ((await asked(() => writeFile(path, kept))) === null) return null
  await ws.loadTree()
  return target
}
async function oldNoteGone(ws: Converts, path: string): Promise<{ back: string | undefined } | null> {
  const kept = await ws.bin(path, false).then(
    (one) => one ?? {},
    () => null,
  )
  return kept && { back: kept.trashId ?? kept.back }
}
export async function convertWebsites(ws: Converts): Promise<number> {
  if (!ws.activeSpace) return 0
  const notes = ws.notes.filter((one) => isMarkdownPath(one.name) && links.urlOf(one.path) !== null)
  let done = 0
  for (const note of notes) if ((await asShortcut(ws, note.path)) !== null) done += 1
  if (done) await ws.loadTree()
  return done
}
