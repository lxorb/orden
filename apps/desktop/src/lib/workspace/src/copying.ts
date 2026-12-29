import type { Cause, PickedFile, Entry } from '@orden/contracts'
import { isHousekeeping } from '@orden/markdown/housekeeping'
import { foldName, isPdfTarget } from '@orden/markdown/links'
import { copiesInto, namedNote, rowIds } from '../../tree/src/api'
import { links } from '../../link-index/src/api'
import {
  asked,
  copyName,
  entryOnDisk,
  filesOnDisk,
  folderOf,
  isMarkdownPath,
  nameOf,
  invoke,
  joinPath,
  log,
  look,
  parent,
  refusedOnDisk,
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
  rootHolding(path: string): string | null
  readonly itemMeta: Pick<ItemMetaStore, 'copied' | 'moved' | 'set'>
  showEntry(entry: Entry): void
  heardGone(path: string): void
  freshEntry(path: string, isFolder: boolean): Entry
  freeNameOnDisk(dir: string, wanted: string, spoken?: (name: string) => boolean): Promise<string>
  fileCame(path: string, kind: 'file' | 'folder', back: null, key: undefined, cause: Cause | null): Promise<void>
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
  const own = namedNote(entry)
  if (!own) return null
  const ending = /\.[^.]+$/.exec(own.name)?.[0] ?? '.md'
  const renamed = `${nameOf(to)}${ending}`
  if (renamed === own.name) return null
  return { from: joinPath(to, own.name), to: joinPath(to, renamed) }
}
export async function copyRows(
  ws: Copies,
  paths: readonly string[],
  into: (from: string) => string,
): Promise<{ landed: string[]; left: { readonly path: string }[] }> {
  const rows = paths.map((path) => rowIds.followed(path))
  await ws.savingSettled()
  const copied = async (from: string, cause: Cause | null): Promise<string> => {
    const folder = into(from)
    if (!copiesInto([from], folder)) throw new Error('cannot go inside itself')
    const entry = await entryOnDisk(from)
    const path = joinPath(folder, await copyNameIn(ws, folder, entry.name, entry.is_dir))
    await copyEntry(ws, entry, { path, folder: entry.is_dir, from }, cause)
    return path
  }
  const { went, left } = await ws.undone.step((cause) => each(rows, ({ path }) => copied(path, cause)))
  return { landed: went, left }
}
export async function copyAgain(ws: Copies, { path, folder, from }: Copied): Promise<void> {
  if (from === undefined) return
  await ws.savingSettled()
  await copyEntry(ws, await entryOnDisk(from), { path, folder, from }, null)
}
async function copyEntry(ws: Copies, entry: Entry, copy: Copied, cause: Cause | null): Promise<void> {
  const { path } = copy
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
  ws.undone.recordFor(cause?.act ?? {}, { kind: 'copy', ...copy })
  await notesCopied(ws, entry, path, cause).catch((error: unknown) => {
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
    const root = ws.rootHolding(own.to)
    ws.itemMeta.moved(own.from, own.to, root)
    ws.protection.moved(own.from, own.to, root)
  }
  await ws.fileCame(path, entry.is_dir ? 'folder' : 'file', null, undefined, cause)
}
async function notesCopied(ws: HoldsOpen, entry: Entry, path: string, cause: Cause | null) {
  const withoutIds = await (await services().rowsCopied()).idsLeftOut(path)
  if (!withoutIds && samePath(parent(entry.path), parent(path))) return
  const { protection } = await import('../../protect/src/api')
  for (const note of filesOf(entry).filter((one) => isMarkdownPath(one.path))) {
    const at = path + note.path.slice(entry.path.length)
    const read = await look(at)
    if (read.kind !== 'text') continue
    const { text } = read
    const kept = withoutIds?.(at, text) ?? text
    const words = (await links.rebased(kept, note.path, at, entry.is_dir ? entry.path : undefined)) ?? kept
    if (words === text || protection.locked(at)) continue
    await changeText(ws, at, turned(text, words), { cause }).catch((error: unknown) => {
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
  const refused = filesOnDisk(ws.rootHolding(into) ?? into) ? refusedOnDisk(files.flatMap(partsOf)) : null
  if (refused) return { landed: [], wrote: [], failed: refused }
  const made: Copied[] = []
  const folders = new Map<string, Copied>()
  const wrote: PickedFile[] = []
  const taken = new Set<string>()
  const freeIn = async (dir: string, wanted: string) =>
    joinPath(dir, await ws.freeNameOnDisk(dir, wanted, (name) => taken.has(foldName(joinPath(dir, name)))))
  let failed: unknown = null
  try {
    for (const file of files) {
      const [top, ...rest] = partsOf(file)
      if (top === undefined) continue
      const known = rest.length ? folders.get(top) : undefined
      const head = known?.path ?? (await freeIn(into, top))
      let path = rest.length ? joinPath(head, rest.join('/')) : head
      if (taken.has(foldName(path))) path = await freeIn(folderOf(path), nameOf(path))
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
  ws.undone.record(...made.map((one) => ({ kind: 'copy' as const, ...one })))
  return { landed: made.map((one) => one.path), wrote, failed }
}
