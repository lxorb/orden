import type { Read } from '@orden/contracts'
import { Kept } from './kept.svelte'
import { removeTaking } from './note-files'
import { readEach, without } from './records'
import { KEPT_HOME } from './space-paths'
import { isRecord, isString } from './stored'
import { joinPath } from './tauri'
import { invoke } from './writes'

export const PAD_NOTE = 'Scratchpad.md'
export interface Pad {
  folder: string
  left?: unknown
}
const padIn = (one: unknown): Pad | null =>
  isRecord(one) && isString(one.folder)
    ? { folder: one.folder, ...(one.left === undefined ? {} : { left: one.left }) }
    : null
let kept: Kept<Record<string, Pad>> | null = null
export const pads = () => (kept ??= new Kept('orden:pads', (saved) => readEach(saved, padIn)))
export interface PadFile {
  root: string
  file: string
  look: Read
}
export async function padGone(accountId: string, { root, file, look }: PadFile): Promise<void> {
  pads().change((all) => without(all, accountId))
  await removeTaking(file, look)
  await invoke('remove_empty_folder', { path: root })
}
export async function padsHome(): Promise<string> {
  return joinPath((await invoke('spaces_root')).replace(/^\/$/, ''), `${KEPT_HOME}/.pads`)
}
