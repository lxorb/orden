import { ChangedSince, type Read, type Was, type WroteOver } from '@orden/contracts'
import { joinPath } from './tauri'
import { invoke, invokeArriving } from './writes'
import { folderOf } from './space-paths'
import { oneWriteAt, windows } from './windows'

type Call = <T>(command: string, args: Record<string, unknown>) => Promise<T>
export const lookThrough = (call: Call, path: string, raw = false): Promise<Read> =>
  call<Read>('look_note', raw ? { path, raw } : { path }).catch((): Read => ({ kind: 'unread' }))
export const look = (path: string, raw = false): Promise<Read> => lookThrough(invoke, path, raw)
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
export async function writeNoteOver(path: string, content: string, was?: Was): Promise<void> {
  const sent = was === undefined ? {} : { was: was === 'none' ? was : { token: was.token } }
  if ((await invoke<WroteOver>('write_note', { path, content, ...sent })) === 'changed') throw new ChangedSince(path)
}
export async function writeInTurn(path: string, content: string, was?: Was): Promise<void> {
  await writeNoteOver(path, content, was)
  if (!windows.alone) windows.say('words', { path, text: content })
  ear?.(path)
}
export const writeTaking = (path: string, content: string): Promise<void> =>
  oneWriteAt(path, (turn) => turn.write(() => writeInTurn(path, content)))
export async function writeArrivedInTurn(path: string, content: string): Promise<void> {
  await invokeArriving('write_note', { path, content, arrived: true })
  if (!windows.alone) windows.say('words', { path, text: content })
}
export const writeArrived = (path: string, content: string): Promise<void> =>
  oneWriteAt(path, (turn) => turn.write(() => writeArrivedInTurn(path, content)))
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
