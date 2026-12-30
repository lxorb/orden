import { Kept } from './kept.svelte'
import { readEach } from './records'
import { KEPT_HOME } from './space-paths'
import { isRecord, isString } from './stored'
import { invoke, joinPath } from './tauri'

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
export async function padsHome(): Promise<string> {
  return joinPath((await invoke('spaces_root')).replace(/^\/$/, ''), `${KEPT_HOME}/.pads`)
}
