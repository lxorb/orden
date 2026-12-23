import { ChangedSince, sentWas, wasOf, type Read, type Was, type WroteOver } from '@orden/contracts'
import { joinPath } from './tauri'
import { invoke, invokeArriving } from './writes'
import { folderOf } from './space-paths'
import { Unanswered } from './locks'
import { waited } from './timing'
import { oneWriteAt, turnsAt, windows } from './windows'

type Call = <T>(command: string, args: Record<string, unknown>) => Promise<T>
export const lookThrough = (call: Call, path: string, raw = false): Promise<Read> =>
  call<Read>('look_note', raw ? { path, raw } : { path }).catch((): Read => ({ kind: 'unread' }))
export const look = (path: string, raw = false): Promise<Read> => lookThrough(invoke, path, raw)
export const readText = (path: string): Promise<string | null> =>
  look(path).then((read) => (read.kind === 'text' ? read.text : null))
const VERSION_WAIT = 10_000
export const keepVersion = (path: string, content: string): Promise<boolean> =>
  Promise.race([
    invoke('snapshot_note', { path, content }).then(
      () => true,
      () => false,
    ),
    waited(VERSION_WAIT).then(() => false),
  ])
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
const seenOf = (read: Read): Was | undefined =>
  read.kind === 'unread' && read.token === undefined ? undefined : wasOf(read)
export const writeNoteOver = (path: string, content: string, was: Was | undefined): Promise<null> =>
  was === 'none' ? writeNoteMade(path, content) : over(invoke, 'write_note', { path, content }, was)
const folderFor = (send: Call, path: string, how: Sent = {}): Promise<unknown> =>
  send('create_folder', { path: folderOf(path), ...how }).catch(() => undefined)
async function writeNoteMade(path: string, content: string): Promise<null> {
  await folderFor(invoke, path)
  return over(invoke, 'write_note', { path, content }, 'none')
}
export async function writeBytesOver(send: Call, path: string, bytes: Uint8Array, was: Was, how: Sent = {}) {
  if (was === 'none') await folderFor(send, path, how)
  return over<null>(send, 'write_bytes', { path, bytes, ...how }, was)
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
  const seen = seenOf(read)
  if (to === 'gone' && kept && read.kind !== 'unread') return over(invokeArriving, 'delete_note', { path }, seen)
  return over(invokeArriving, 'trash_item', { path, kind: was === 'folder' ? 'folder' : 'note', ...how }, seen)
}
export function saidElsewhere(path: string, text: string): void {
  if (!windows.alone) windows.say('words', { path, text })
}
export async function writeInTurn(path: string, content: string, read: Read): Promise<void> {
  await writeNoteOver(path, content, seenOf(read))
  saidElsewhere(path, content)
  ear?.(path)
}
export const writeTaking = (path: string, content: string): Promise<void> =>
  oneWriteAt(path, async (turn) => {
    const read = await look(path)
    await turn.write(() => writeInTurn(path, content, read))
  })
export function answered<T>(paths: readonly string[], act: () => Promise<T>): Promise<T> {
  let acting: Promise<T> | undefined
  return turnsAt(paths, (turn) => turn.write(() => (acting = act()))).catch((error: unknown) => {
    if (acting && error instanceof Unanswered) return acting
    throw error
  })
}
export const removeTaking = <T>(path: string, read?: Read, command = 'delete_note', how: Sent = {}): Promise<T> =>
  answered([path], async () => over<T>(invoke, command, { path, ...how }, seenOf(read ?? (await look(path)))))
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
