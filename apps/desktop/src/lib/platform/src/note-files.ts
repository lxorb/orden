import { ChangedSince, sentWas, wasOf, type Read, type Was, type WroteOver } from '@orden/contracts'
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
export const keepVersion = (path: string, content: string): Promise<boolean> =>
  invoke('snapshot_note', { path, content }).then(
    () => true,
    () => false,
  )
let ear: ((path: string) => void) | null = null
export function hearNoteWrites(one: (path: string) => void): () => void {
  ear = one
  return () => {
    if (ear === one) ear = null
  }
}
type Sent = Record<string, unknown>
async function over<T>(send: Call, command: string, args: Sent & { path: string }, was?: Was): Promise<T> {
  const answer = await send<T | WroteOver>(command, was === undefined ? args : { ...args, was: sentWas(was) })
  if (answer === 'changed') throw new ChangedSince(args.path)
  return answer as T
}
export const writeNoteOver = (path: string, content: string, was?: Was): Promise<null> =>
  over(invoke, 'write_note', { path, content }, was)
const folderFor = (send: Call, path: string, how: Sent = {}): Promise<unknown> =>
  send('create_folder', { path: folderOf(path), ...how }).catch(() => undefined)
export async function writeNoteMade(path: string, content: string): Promise<null> {
  await folderFor(invoke, path)
  return writeNoteOver(path, content, 'none')
}
export async function writeBytesMade(send: Call, path: string, bytes: Uint8Array, how: Sent = {}): Promise<null> {
  await folderFor(send, path, how)
  return over(send, 'write_bytes', { path, bytes, ...how }, 'none')
}
export async function writeArrivedOver(path: string, content: string, was: Was, how: Sent = {}): Promise<null> {
  if (was === 'none') await folderFor(invokeArriving, path, { arrived: true })
  return over(invokeArriving, 'write_note', { path, content, ...how, arrived: true }, was)
}
export async function removedOver(
  path: string,
  was: Read | 'folder',
  to: 'gone' | 'bin',
  how: Sent = {},
): Promise<{ id: string } | null> {
  const read: Read = was === 'folder' ? { kind: 'unread' } : was
  const kept = read.kind !== 'text' || !read.text.trim() || (await keepVersion(path, read.text))
  const seen = read.kind === 'unread' && read.token === undefined ? undefined : wasOf(read)
  if (to === 'gone' && kept && read.kind !== 'unread') return over(invokeArriving, 'delete_note', { path }, seen)
  return over(invokeArriving, 'trash_item', { path, kind: was === 'folder' ? 'folder' : 'note', ...how }, seen)
}
export function saidElsewhere(path: string, text: string): void {
  if (!windows.alone) windows.say('words', { path, text })
}
export async function writeInTurn(path: string, content: string, was?: Was): Promise<void> {
  await writeNoteOver(path, content, was)
  saidElsewhere(path, content)
  ear?.(path)
}
export const writeTaking = (path: string, content: string): Promise<void> =>
  oneWriteAt(path, (turn) => turn.write(() => writeInTurn(path, content)))
export type Taken = 'next' | 'refuse'
export async function writeNoteNew(path: string, content: string, taken: Taken): Promise<string | null> {
  const landed = await invoke<unknown>('write_note', { path, content, fresh: path, taken })
  const made = landedAt(path, landed)
  if (made === null) return null
  saidElsewhere(made, content)
  ear?.(made)
  return made
}
export function landedAt(fresh: string, landed: unknown): string | null {
  if (typeof landed === 'string') return joinPath(folderOf(fresh), landed)
  if (landed === null) return null
  throw new Error(`${fresh} was not said to be made`)
}
