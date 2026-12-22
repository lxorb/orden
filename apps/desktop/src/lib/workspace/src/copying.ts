import type { PickedFile, Entry } from '@orden/contracts'
import { isHousekeeping } from '@orden/markdown/housekeeping'
import { foldName, isPdfTarget } from '@orden/markdown/links'
import { isReserved } from '@orden/markdown/note-name'
import { freePath } from '@orden/markdown/paths'
import { copiesInto, folderNote, isFolderNote } from '../../tree/src/api'
import { links } from '../../link-index/src/api'
import {
  asked,
  copyName,
  folderOf,
  isMarkdownPath,
  nameOf,
  invoke,
  joinPath,
  look,
  oneWriteAt,
  parent,
  quietly,
  samePath,
  writeInTurn,
} from '../../platform/src/api'
import type { Protection } from '../../protect/src/api'
import type { ItemMetaStore } from '../../space-kept/src/api'
import type { Copied, FileActions } from '../../file-undo/src/api'
import { copyPath, writeFresh } from '../../file-writes/src/api'
import { services } from './services'

export interface Copies {
  readonly undone: FileActions
  readonly protection: Pick<Protection, 'copied' | 'moved'>
  rootHolding(path: string | null): string | null
  readonly itemMeta: Pick<ItemMetaStore, 'copied' | 'moved' | 'set'>
  entryAt(path: string): Entry | null
  showEntry(entry: Entry): void
  heardGone(path: string): void
  freshEntry(path: string, isFolder: boolean): Entry
  freeNameOnDisk(dir: string, wanted: string): Promise<string>
  fileCame(path: string, kind: 'file' | 'folder'): Promise<void>
  pageNoteForPdf(path: string): Promise<string | null>
  savingSettled(): Promise<void>
}
export interface Copying {
  from: string
  into: string
}
async function copyNameIn(
  ws: Pick<Copies, 'freeNameOnDisk'>,
  dir: string,
  name: string,
  folder: boolean,
): Promise<string> {
  if ((await ws.freeNameOnDisk(dir, name)) === name) return name
  return ws.freeNameOnDisk(dir, folder ? `${name} copy` : copyName(name))
}
function ownNoteRenamed(entry: Entry, to: string): { from: string; to: string } | null {
  const own = folderNote(entry)
  if (!own || !isFolderNote(own.path)) return null
  const ending = /\.[^.]+$/.exec(own.name)?.[0] ?? '.md'
  const renamed = `${nameOf(to)}${ending}`
  if (renamed === own.name) return null
  return { from: joinPath(to, own.name), to: joinPath(to, renamed) }
}
export async function copyRows(ws: Copies, rows: readonly Copying[]): Promise<string[]> {
  await ws.savingSettled()
  const made: Copied[] = []
  for (const { from, into } of rows) {
    const entry = ws.entryAt(from)
    if (!entry || !copiesInto([from], into)) continue
    const path = joinPath(into, await copyNameIn(ws, into, entry.name, entry.is_dir))
    if (await copyEntry(ws, entry, path)) made.push({ path, folder: entry.is_dir, from })
  }
  if (made.length) ws.undone.record({ kind: 'copy', made })
  return made.map((one) => one.path)
}
export async function copyAgain(ws: Copies, made: readonly Copied[]): Promise<void> {
  await ws.savingSettled()
  const again: Copied[] = []
  for (const one of made) {
    const entry = one.from === undefined ? null : ws.entryAt(one.from)
    if (entry && (await copyEntry(ws, entry, one.path))) again.push(one)
  }
  if (again.length) ws.undone.record({ kind: 'copy', made: again })
}
async function copyEntry(ws: Copies, entry: Entry, path: string): Promise<boolean> {
  ws.showEntry(ws.freshEntry(path, entry.is_dir))
  const landed = await asked(async () => {
    await copyPath(entry.path, path)
    return true
  }).catch(() => false)
  if (!landed) {
    ws.heardGone(path)
    return false
  }
  await notesCopied(entry, path)
  ws.itemMeta.copied(entry.path, path)
  ws.protection.copied(entry.path, path, ws.rootHolding(entry.path), ws.rootHolding(path))
  const own = ownNoteRenamed(entry, path)
  const renamed =
    own !== null &&
    (await asked(async () => {
      await invoke('rename_note', own)
      return true
    }).catch(() => false))
  if (own && renamed) {
    ws.itemMeta.moved(own.from, own.to)
    ws.protection.moved(own.from, own.to, ws.rootHolding(own.to))
  }
  await ws.fileCame(path, entry.is_dir ? 'folder' : 'file')
  return true
}
function notesIn(entry: Entry): Entry[] {
  if (!entry.is_dir) return isMarkdownPath(entry.name) ? [entry] : []
  return entry.children.flatMap(notesIn)
}
async function notesCopied(entry: Entry, path: string) {
  const { numbersAt, withoutIds } = await services().rowsCopied()
  const numbered = numbersAt(path)
  if (!numbered && samePath(parent(entry.path), parent(path))) return
  const { protection } = await import('../../protect/src/api')
  for (const note of notesIn(entry)) {
    const at = path + note.path.slice(entry.path.length)
    const read = await look(at)
    if (read.kind !== 'text') continue
    const { text } = read
    const kept = (numbered ? withoutIds(at, text) : null) ?? text
    const words = (await links.rebased(kept, note.path, at, entry.is_dir ? entry.path : undefined)) ?? kept
    if (words === text || protection.locked(at)) continue
    await oneWriteAt(at, (turn) => turn.write(() => writeInTurn(at, words, read).catch(quietly))).catch(quietly)
  }
}
function partsOf(file: PickedFile): string[] {
  const inside = (file.webkitRelativePath ?? '').trim()
  return (inside.length ? inside : file.name).split(/[\\/]/).filter((part) => part && part !== '.' && part !== '..')
}
export const withoutHousekeeping = (files: readonly PickedFile[]): PickedFile[] =>
  files.filter((file) => !isHousekeeping(partsOf(file).slice(1).join('/')))
export async function bringIn(
  ws: Copies,
  files: readonly PickedFile[],
  into: string,
): Promise<{ landed: string[]; wrote: PickedFile[]; failed: unknown }> {
  const kept = files.flatMap(partsOf).find(isReserved)
  if (kept !== undefined) {
    const failed = new Error(`${kept} is a name Windows keeps for a device, so a note or folder cannot be called it`)
    return { landed: [], wrote: [], failed }
  }
  const made: Copied[] = []
  const folders = new Map<string, Copied>()
  const wrote: PickedFile[] = []
  const taken = new Set<string>()
  const freeIn = async (dir: string, wanted: string) => {
    let name = await ws.freeNameOnDisk(dir, wanted)
    while (taken.has(foldName(joinPath(dir, name)))) {
      name = await ws.freeNameOnDisk(
        dir,
        freePath(name, (one) => taken.has(foldName(joinPath(dir, one)))),
      )
    }
    return name
  }
  let failed: unknown = null
  try {
    for (const file of files) {
      const [top, ...rest] = partsOf(file)
      if (top === undefined) continue
      const known = rest.length ? folders.get(top) : undefined
      const head = known?.path ?? joinPath(into, await freeIn(into, top))
      let path = rest.length ? joinPath(head, rest.join('/')) : head
      if (taken.has(foldName(path))) path = joinPath(folderOf(path), await freeIn(folderOf(path), nameOf(path)))
      const landed = await writeFresh(path, new Uint8Array(await file.arrayBuffer()), known ? path : head)
      taken.add(foldName(landed))
      wrote.push(file)
      if (known) continue
      const at = { path: rest.reduce((one) => folderOf(one), landed), folder: rest.length > 0 }
      made.push(at)
      if (rest.length) folders.set(top, at)
      ws.showEntry(ws.freshEntry(at.path, at.folder))
      if (!rest.length && isPdfTarget(landed)) at.path = (await ws.pageNoteForPdf(landed)) ?? landed
    }
  } catch (error) {
    failed = error
  }
  if (made.length) ws.undone.record({ kind: 'copy', made })
  return { landed: made.map((one) => one.path), wrote, failed }
}
