import { type Cause, unawaited, type Was } from '@orden/contracts'
import { underWay } from '../../parting/src/api'
import { links } from '../../link-index/src/api'
import {
  deletedOver,
  foldedPath,
  folderOf,
  joinPath,
  landedAt,
  invoke,
  oneWriteAt,
  writeBytesOver,
  writeNoteNew,
  writeNoteOver,
} from '../../platform/src/api'
import { wroteHere } from '../../documents/src/api'
import { changeText, heard, type HoldsOpen } from './change-text'

export {
  type Changed,
  changeText,
  hearWrites,
  type Hearing,
  type HoldsOpen,
  type Make,
  turned,
  Unwritten,
  unwritten,
} from './change-text'
export const writeBy = (path: string, content: string | null, write: () => Promise<unknown>): Promise<void> =>
  underWay(writtenBy(path, content, write))
async function writtenBy(path: string, content: string | null, write: () => Promise<unknown>): Promise<void> {
  const ear = heard()
  const was = await ear?.there(path)
  await write()
  if (!ear) return
  if (!was) await ear.made(path)
  else if (content === null) await ear.changed?.(path)
  else ear.wrote(path, content)
}
const hearNew = new Set<(path: string) => void>()
export const hearNewFiles = (heard: (path: string) => void) => hearNew.add(heard)
const newHere = (path: string) => hearNew.forEach((heard) => heard(path))
type Made = (path: string) => Cause | undefined
export async function writeIfAbsent(path: string, content: string, by?: Made): Promise<boolean> {
  const made = await oneWriteAt(path, (turn) => turn.write(() => writeNoteNew(path, content, 'refuse')))
  if (made === null) return false
  await told(made, content, by)
  return true
}
export async function writeWhole(ws: HoldsOpen, path: string, content: string): Promise<void> {
  if (await writeIfAbsent(path, content)) return
  const { kind } = await changeText(ws, path, () => content)
  if (kind === 'left') throw new Error(`${path} could not be read`)
}
export async function writeBytesIfAbsent(path: string, bytes: Uint8Array): Promise<void> {
  await writeBytesOver(invoke, path, bytes, 'none')
  await links.cameBack(path, false)
  await heard()?.made(path)
}
export async function writeBytes(path: string, bytes: Uint8Array, was: Was | 'picked'): Promise<void> {
  await writeBy(path, null, async () => {
    if (was === 'picked') await invoke('write_picked', { path, bytes })
    else await writeBytesOver(invoke, path, bytes, was)
    await links.cameBack(path, false)
  })
}
export async function writeFresh(path: string, bytes: Uint8Array, fresh = path): Promise<string> {
  const made = landedAt(fresh, await invoke('write_bytes', { path, bytes, was: { fresh, taken: 'next' } }))
  if (made === null) throw new Error(`${path} was not made`)
  newHere(made)
  await links.cameBack(made, false)
  await heard()?.made(made)
  return made
}
export async function writeNewNote(path: string, content: string, by?: Made): Promise<string> {
  const made = await writeNoteNew(path, content, 'next')
  if (made === null) throw new Error(`${path} was not made`)
  await told(made, content, by)
  return made
}
async function told(made: string, content: string, by?: Made) {
  newHere(made)
  links.noteSaved(made, content, 'here', by?.(made))
  await heard()?.made(made)
  unawaited(wroteHere(made))
}
const EDITED_IN_PLACE = /\.(md|markdown|mdown|mkd|canvas|base|pages|url|webloc|chat|term)$/i
export const editedInPlace = (name: string): boolean => EDITED_IN_PLACE.test(name.trim())
export async function saveAsset(notePath: string, folder: string, name: string, bytes: Uint8Array): Promise<string> {
  const fresh = editedInPlace(name)
  const relative = await invoke('save_asset', { notePath, folder, name, fresh, bytes })
  await heard()?.made(foldedPath(joinPath(folderOf(notePath), relative)))
  return relative
}
export async function writeHighlights(path: string, content: string, was: Was): Promise<void> {
  if (!content && was === 'none') return
  await writeBy(path, content, () => (content ? writeNoteOver(path, content, was) : deletedOver(invoke, path, was)))
}
export async function copyPath(from: string, to: string): Promise<void> {
  await invoke('copy_path', { from, to })
  newHere(to)
}
