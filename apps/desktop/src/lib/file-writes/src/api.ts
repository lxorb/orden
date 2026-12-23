import { unawaited } from '@orden/contracts'
import { links } from '../../link-index/src/api'
import { hearNoteWrites, landedAt, invoke, oneWriteAt, writeBytesOver, writeNoteNew } from '../../platform/src/api'
import { wroteHere } from '../../documents/src/api'
import { PDF_SIDECAR } from '@orden/markdown/links'
import { changeText, type HoldsOpen } from './change-text'

export { type Changed, changeText, type HoldsOpen, type Make, turned, Unwritten, unwritten } from './change-text'
export interface Hearing {
  there(path: string): Promise<boolean>
  made(path: string): Promise<void>
  wrote(path: string, content: string): void
  changed?: Hearing['made']
}
let hearing: Hearing | null = null
export function hearWrites(one: Hearing): () => void {
  hearing = one
  const deaf = hearNoteWrites((path) => void one.changed?.(path))
  return () => {
    deaf()
    if (hearing === one) hearing = null
  }
}
export async function writeBy(path: string, content: string | null, write: () => Promise<unknown>): Promise<void> {
  const ear = hearing
  const was = await ear?.there(path)
  await write()
  if (!ear) return
  if (!was) await ear.made(path)
  else if (content === null) await ear.changed?.(path)
  else ear.wrote(path, content)
}
export async function writeIfAbsent(path: string, content: string): Promise<boolean> {
  const made = await oneWriteAt(path, (turn) => turn.write(() => writeNoteNew(path, content, 'refuse')))
  if (made === null) return false
  await told(made, content)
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
  await hearing?.made(path)
}
export async function writeBytes(path: string, bytes: Uint8Array): Promise<void> {
  await writeBy(path, null, async () => {
    await invoke('write_bytes', { path, bytes })
    await links.cameBack(path, false)
  })
}
export async function writeFresh(path: string, bytes: Uint8Array, fresh = path): Promise<string> {
  const made = landedAt(fresh, await invoke<unknown>('write_bytes', { path, bytes, fresh, taken: 'next' }))
  if (made === null) throw new Error(`${path} was not made`)
  await links.cameBack(made, false)
  await hearing?.made(made)
  return made
}
export async function writeNewNote(path: string, content: string): Promise<string> {
  const made = await writeNoteNew(path, content, 'next')
  if (made === null) throw new Error(`${path} was not made`)
  await told(made, content)
  return made
}
async function told(made: string, content: string) {
  links.noteSaved(made, content)
  await hearing?.made(made)
  unawaited(wroteHere(made))
}
function besideNote(notePath: string, relative: string): string {
  const parts = notePath.split(/[/\\]/).slice(0, -1)
  for (const part of relative.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join(notePath.includes('\\') ? '\\' : '/')
}
const EDITED_IN_PLACE = /\.(md|markdown|mdown|mkd|canvas|base|pages|url|webloc|chat|term)$/i
export const editedInPlace = (name: string): boolean => EDITED_IN_PLACE.test(name.trim())
export async function saveAsset(notePath: string, folder: string, name: string, bytes: Uint8Array): Promise<string> {
  const fresh = editedInPlace(name)
  const relative = await invoke<string>('save_asset', { notePath, folder, name, fresh, bytes })
  await hearing?.made(besideNote(notePath, relative))
  return relative
}
export async function writeHighlights(path: string, content: string): Promise<void> {
  await writeBy(`${path}${PDF_SIDECAR}`, content, () => invoke('write_highlights', { path, content }))
}
export async function copyPath(from: string, to: string): Promise<void> {
  await invoke('copy_path', { from, to })
}
