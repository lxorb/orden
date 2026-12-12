import { invoke, joinPath } from './tauri'
import { folderOf } from './space-paths'
import { oneWriteAt, windows } from './windows'

export const readText = (path: string): Promise<string | null> =>
  invoke<string>('read_note', { path }).catch(() => null)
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
export async function writeInTurn(path: string, content: string, arrived = false): Promise<void> {
  await invoke('write_note', arrived ? { path, content, arrived } : { path, content })
  if (!windows.alone) windows.say('words', { path, text: content })
  if (!arrived) ear?.(path)
}
export const writeTaking = (path: string, content: string, arrived = false): Promise<void> =>
  oneWriteAt(path, (turn) => turn.write(() => writeInTurn(path, content, arrived)))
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
