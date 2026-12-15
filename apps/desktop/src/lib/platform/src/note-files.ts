import type { Read } from '@orden/contracts'
import { fileThere } from './file-there'
import { joinPath } from './tauri'
import { invoke, invokeArriving } from './writes'
import { folderOf } from './space-paths'
import { oneWriteAt, windows } from './windows'

export async function look(path: string, raw = false): Promise<Read> {
  const text = await invoke<string>('read_note', raw ? { path, raw } : { path }).catch(() => null)
  if (text !== null) return { kind: 'text', text }
  return (await fileThere(path, raw)) ? { kind: 'unread' } : { kind: 'gone' }
}
export const readText = (path: string): Promise<string | null> =>
  look(path).then((read) => (read.kind === 'text' ? read.text : null))
export async function keepVersion(path: string, content: string): Promise<void> {
  await invoke('snapshot_note', { path, content }).catch(() => undefined)
}
let ear: ((path: string) => void) | null = null
export function hearNoteWrites(one: (path: string) => void): () => void {
  ear = one
  return () => {
    if (ear === one) ear = null
  }
}
export async function writeInTurn(path: string, content: string): Promise<void> {
  await invoke('write_note', { path, content })
  if (!windows.alone) windows.say('words', { path, text: content })
  ear?.(path)
}
export const writeTaking = (path: string, content: string): Promise<void> =>
  oneWriteAt(path, (turn) => turn.write(() => writeInTurn(path, content)))
export const writeArrived = (path: string, content: string): Promise<void> =>
  oneWriteAt(path, (turn) =>
    turn.write(async () => {
      await invokeArriving('write_note', { path, content, arrived: true })
      if (!windows.alone) windows.say('words', { path, text: content })
    }),
  )
export type Taken = 'next' | 'refuse'
export async function writeNoteNew(path: string, content: string, taken: Taken): Promise<string | null> {
  const landed = await invoke<unknown>('write_note', { path, content, fresh: path, taken })
  const made = landedAt(path, landed)
  if (made === null) return null
  if (!windows.alone) windows.say('words', { path: made, text: content })
  ear?.(made)
  return made
}
export function landedAt(fresh: string, landed: unknown): string | null {
  if (typeof landed === 'string') return joinPath(folderOf(fresh), landed)
  if (landed === null) return null
  throw new Error(`${fresh} was not said to be made`)
}
