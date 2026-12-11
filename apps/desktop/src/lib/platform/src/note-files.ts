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
export async function writeNewInTurn(path: string, content: string): Promise<string> {
  const landed = await invoke<string | null>('write_note', { path, content, fresh: path })
  const made = landed ? joinPath(folderOf(path), landed) : path
  if (!windows.alone) windows.say('words', { path: made, text: content })
  ear?.(made)
  return made
}
