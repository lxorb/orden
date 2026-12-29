import type { FileActions } from '../../file-undo/src/api'
import {
  extensionOf,
  faultSaid,
  folderOf,
  joinPath,
  log,
  nameFault,
  nameOf,
  nameToWrite,
  onDisk,
  samePath,
  shownName,
} from '../../platform/src/api'
import { folderOfNote, rowIds } from '../../tree/src/api'
import { notice } from '../../ui-kit/src/api'
import { failed } from './notices.svelte'

export interface Retitles {
  readonly spaces: readonly { readonly root: string }[]
  readonly undone: FileActions
  namesBeside(path: string): string[]
  rename(path: string, name: string): Promise<void>
  retitle(path: string, typed: string): Promise<string | null>
}
export async function retitle(ws: Retitles, path: string, typed: string): Promise<string | null> {
  const wanted = typed.trim()
  if (wanted === shownName(nameOf(path))) return null
  if (!wanted) return 'A note needs a name'
  const extension = extensionOf(nameOf(path), false)
  const name = nameToWrite(wanted, extension)
  const title = name.slice(0, -extension.length)
  const folder = folderOfNote(ws.spaces, path)
  const refused = async (at: string, typed: string, extension: string) => {
    const fault = nameFault({ typed, extension, taken: ws.namesBeside(at), current: nameOf(at) })
    if (fault) return faultSaid(fault)
    const there = joinPath(folderOf(at), nameToWrite(typed, extension))
    return !samePath(there, at) && (await onDisk(there)) === 'there' ? faultSaid('taken') : null
  }
  const fault = (await refused(path, wanted, extension)) ?? (folder && (await refused(folder, title, '')))
  if (fault) return fault
  const at = rowIds.followed(path)
  await ws.undone.batch(async () => {
    if (folder && !(await renamed(ws, folder, title, () => void ws.retitle(at.path, typed)))) return
    await renamed(ws, at.path, name)
  })
  return null
}
async function renamed(ws: Retitles, path: string, name: string, again?: () => void): Promise<boolean> {
  const at = rowIds.followed(path)
  try {
    await ws.rename(path, name)
    return true
  } catch (error) {
    log('warn', `rename: ${path} not renamed to ${name} - ${String(error)}`)
    failed.tell('Not done', again ?? (() => void renamed(ws, at.path, name)))
    return false
  }
}
export async function renameRow(ws: Retitles, path: string, name: string): Promise<void> {
  if (folderOfNote(ws.spaces, path)) {
    const refused = await retitle(ws, path, name)
    if (refused) notice.say(refused)
  } else await renamed(ws, path, name)
}
