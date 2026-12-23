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
  entryOnDisk,
  folderOf,
  isMarkdownPath,
  nameOf,
  invoke,
  joinPath,
  log,
  look,
  parent,
  samePath,
  SHARED_TO_READ,
} from '../../platform/src/api'
import type { Protection } from '../../protect/src/api'
import type { ItemMetaStore } from '../../space-kept/src/api'
import type { Copied, FileActions } from '../../file-undo/src/api'
import { changeText, copyPath, type HoldsOpen, turned, writeFresh } from '../../file-writes/src/api'
import { each } from './left'
import { services } from './services'
import { filesOf } from './space-files.svelte'

export interface Copies extends HoldsOpen {
  readonly undone: FileActions
  readonly protection: Pick<Protection, 'copied' | 'moved'>
  rootHolding(path: string | null): string | null
  readonly itemMeta: Pick<ItemMetaStore, 'copied' | 'moved' | 'set'>
  showEntry(entry: Entry): void
  heardGone(path: string): void
  freshEntry(path: string, isFolder: boolean): Entry
  freeNameOnDisk(dir: string, wanted: string): Promise<string>
  fileCame(path: string, kind: 'file' | 'folder'): Promise<void>
  pageNoteForPdf(path: string): Promise<string | null>
  savingSettled(): Promise<void>
}
async function copyNameIn(
  ws: Pick<Copies, 'freeNameOnDisk'>,
  dir: string,
  name: string,
  folder: boolean,
): Promise<string> {
  if ((await ws.freeNameOnDisk(dir, name)) === name) return name
  return ws.freeNameOnDisk(dir, copyName(name, folder))
}
function ownNoteRenamed(entry: Entry, to: string): { from: string; to: string } | null {
  const own = folderNote(entry)
  if (!own || !isFolderNote(own.path)) return null
  const ending = /\.[^.]+$/.exec(own.name)?.[0] ?? '.md'
  const renamed = `${nameOf(to)}${ending}`
  if (renamed === own.name) return null
  return { from: joinPath(to, own.name), to: joinPath(to, renamed) }
}
export async function copyRows(
  ws: Copies,
  paths: readonly string[],
  into: (from: string) => string,
): Promise<{ landed: string[]; left: string[] }> {
  await ws.savingSettled()
  const { went, left } = await each(paths, async (from): Promise<Copied> => {
    const folder = into(from)
    if (!copiesInto([from], folder)) throw new Error('cannot go inside itself')
    const entry = await entryOnDisk(from)
    const path = joinPath(folder, await copyNameIn(ws, folder, entry.name, entry.is_dir))
    await copyEntry(ws, entry, path)
    return { path, folder: entry.is_dir, from }
  })
  recorded(ws, went)
  return { landed: went.map((one) => one.path), left }
}
const recorded = (ws: Pick<Copies, 'undone'>, made: readonly Copied[]) =>
  ws.undone.record(...made.map((one) => ({ kind: 'copy' as const, ...one })))
export async function copyAgain(ws: Copies, { path, folder, from }: Copied): Promise<void> {
  if (from === undefined) return
  await ws.savingSettled()
  await copyEntry(ws, await entryOnDisk(from), path)
  recorded(ws, [{ path, folder, from }])
}
async function copyEntry(ws: Copies, entry: Entry, path: string): Promise<void> {
  ws.showEntry(ws.freshEntry(path, entry.is_dir))
  try {
    const landed = await asked(async () => {
      await copyPath(entry.path, path)
      return true
    })
    if (!landed) throw new Error(SHARED_TO_READ)
  } catch (error) {
    ws.heardGone(path)
    throw error
  }
  await notesCopied(ws, entry, path).catch((error: unknown) => {
    log('error', `the notes in ${path} still say what ${entry.path} says - ${String(error)}`)
  })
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
}
async function notesCopied(ws: HoldsOpen, entry: Entry, path: string) {
  const { numbersAt, withoutIds } = await services().rowsCopied()
  const numbered = numbersAt(path)
  if (!numbered && samePath(parent(entry.path), parent(path))) return
  const { protection } = await import('../../protect/src/api')
  for (const note of filesOf(entry).filter((one) => isMarkdownPath(one.path))) {
    const at = path + note.path.slice(entry.path.length)
    const read = await look(at)
    if (read.kind !== 'text') continue
    const { text } = read
    const kept = (numbered ? withoutIds(at, text) : null) ?? text
    const words = (await links.rebased(kept, note.path, at, entry.is_dir ? entry.path : undefined)) ?? kept
    if (words === text || protection.locked(at)) continue
    await changeText(ws, at, turned(text, words)).catch((error: unknown) => {
      log('warn', `copy: the links in ${at} still say what ${note.path} says - ${String(error)}`)
    })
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
  recorded(ws, made)
  return { landed: made.map((one) => one.path), wrote, failed }
}
