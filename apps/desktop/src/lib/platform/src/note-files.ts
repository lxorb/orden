import {
  mustTake,
  sentWas,
  SomeUnwritten,
  tookOr,
  unawaited,
  wasOf,
  type Read,
  type Took,
  type Was,
} from '@orden/contracts'
import type { Args, Gives, Invoke } from '../../crate/src/api'
import { literal, PICTURE_HOST, pictureBytes } from './images'
import { Kept } from './kept.svelte'
import { readEach, without } from './records'
import { fileThere } from './root-there'
import { internal, isNative, joinPath } from './tauri'
import { invoke, invokeArriving } from './writes'
import { shownName } from '@orden/markdown/note-name'
import { folderOf, KEPT_HOME, nameOf } from './space-paths'
import { isRecord, isString } from './stored'
import { Unanswered } from './locks'
import { BASE, waited } from './timing'
import { turnsAt, windows } from './windows'

const ADDRESS = new RegExp(
  `(?:${PICTURE_HOST}|${literal(BASE)})/i/([0-9a-fA-F]{64})((?:\\.[0-9a-zA-Z]+)?)(?![0-9a-zA-Z])`,
  'g',
)
const COPY = /(?<![\w./-])(?:\.\/)?assets\/([0-9a-f]{64})((?:\.[0-9a-z]+)?)(?![0-9a-z./])/gi
const HOLDS_PICTURES = /\.(md|markdown|mdown|mkd|canvas)$/i
const hasFilesBeside = (path: string): boolean =>
  HOLDS_PICTURES.test(path) && isNative && !internal.routed?.('write_note', { path })
const turned = (path: string, text: string, from: RegExp, to: string): string =>
  text.replace(from, (whole, hash: string, ending: string) =>
    hasFilesBeside(path) ? `${to}/${hash.toLowerCase()}${ending}` : whole,
  )
const asFiled = (path: string, text: string): string => turned(path, text, ADDRESS, 'assets')
export const asRead = (path: string, filed: string): string => turned(path, filed, COPY, `${BASE}/i`)
function copiesIn(path: string, filed: string): string[] {
  const found = [...filed.matchAll(COPY)]
  if (!found.length || !hasFilesBeside(path)) return []
  return [...new Set(found.map(([, hash = '', ending = '']) => `${hash.toLowerCase()}${ending}`))]
}
export const lookThrough = (call: Invoke, path: string, raw = false): Promise<Read> =>
  call('look_note', { path, ...(raw && { raw }) }).catch((): Read => ({ kind: 'unread' }))
export async function look(path: string, raw = false): Promise<Read> {
  const read = await lookThrough(invoke, path, raw)
  return read.kind === 'text' ? { ...read, text: asRead(path, read.text) } : read
}
export const readText = (path: string): Promise<string | null> =>
  look(path).then((read) => (read.kind === 'text' ? read.text : null))
const VERSION_WAIT = 10_000
export async function versionKept(path: string, content: string): Promise<boolean> {
  if (!content.trim()) return true
  const kept = invoke('snapshot_note', { path, content }).then(
    () => true,
    () => false,
  )
  return Promise.race([kept, waited(VERSION_WAIT).then(() => false)])
}
export async function keepVersion(path: string, content: string): Promise<true> {
  if (await versionKept(path, content)) return true
  throw new SomeUnwritten(`${shownName(nameOf(path))} could not be written.`)
}
const OVER = ['write_note', 'write_bytes', 'delete_note', 'trash_item'] as const
type Over = (typeof OVER)[number]
export const saysTook = (command: string): boolean => OVER.some((one) => one === command)
type How<K extends Over> = Omit<Args<K>, 'path' | 'was'> & { arrived?: boolean; raw?: boolean }
async function over<K extends Over>(send: Invoke, command: K, args: How<K> & { path: string }, was: Was | undefined) {
  const sent = { ...args, ...(was !== undefined && { was: sentWas(was) }) } as unknown as Args<K>
  const answer = await (send as (command: K, args: Args<K>) => Promise<Gives<K>>)(command, sent)
  return mustTake<unknown>(args.path, answer) as Gives<K>
}
const seenOf = (read: Read): Was | undefined =>
  read.kind === 'unread' && read.token === undefined ? undefined : wasOf(read)
type NoteHow = Omit<How<'write_note'>, 'content'>
async function noteOver(send: Invoke, path: string, content: string, was: Was, how: NoteHow = {}): Promise<Read> {
  const filed = asFiled(path, content)
  const { now } = await over(send, 'write_note', { path, content: filed, ...how }, was)
  unawaited(copiesBeside(path, filed, send))
  return now.kind === 'unread' && now.token ? { ...now, kind: 'text', text: asRead(path, filed) } : now
}
export const writeNoteOver = (path: string, content: string, was: Was): Promise<Read> =>
  was === 'none' ? writeNoteMade(path, content) : noteOver(invoke, path, content, was)
const folderFor = (send: Invoke, path: string, how: { arrived?: boolean } = {}): Promise<unknown> =>
  send('create_folder', { path: folderOf(path), ...how }).catch(() => undefined)
async function writeNoteMade(path: string, content: string): Promise<Read> {
  await folderFor(invoke, path)
  return noteOver(invoke, path, content, 'none')
}
type BytesHow = Omit<How<'write_bytes'>, 'bytes'>
export async function writeBytesOver(send: Invoke, path: string, bytes: Uint8Array, was: Was, how: BytesHow = {}) {
  if (was === 'none') await folderFor(send, path, how)
  return over(send, 'write_bytes', { path, bytes, ...how }, was)
}
export const keepOwn = (send: Invoke, path: string, words: string): Promise<unknown> =>
  send('write_own', { path, bytes: new TextEncoder().encode(words) })
export const deletedOver = (send: Invoke, path: string, was: Was) => over(send, 'delete_note', { path }, was)
export const binned = (send: Invoke, path: string, how: How<'trash_item'>) =>
  over(send, 'trash_item', { path, ...how }, undefined)
export async function writeArrivedOver(path: string, content: string, was: Was, how: NoteHow = {}): Promise<Read> {
  if (was === 'none') await folderFor(invokeArriving, path, { arrived: true })
  return noteOver(invokeArriving, path, content, was, { ...how, arrived: true })
}
const beside = new Set<string>()
async function pictureBeside(send: Invoke, target: string, name: string): Promise<void> {
  if (await fileThere(target)) return
  const bytes = await pictureBytes(`${BASE}/i/${name}`)
  if (!bytes) throw new Error(`${name} could not be fetched`)
  const how = send === invokeArriving ? { arrived: true } : {}
  await writeBytesOver(send, target, new Uint8Array(await bytes.arrayBuffer()), 'none', how)
}
export const picturesBeside = (path: string, text: string): Promise<void> =>
  copiesBeside(path, asFiled(path, text), invoke)
async function copiesBeside(path: string, filed: string, send: Invoke): Promise<void> {
  for (const name of copiesIn(path, filed)) {
    const target = joinPath(folderOf(path), `assets/${name}`)
    if (beside.has(target)) continue
    beside.add(target)
    await pictureBeside(send, target, name).catch(() => beside.delete(target))
  }
}
export async function removedOver(
  path: string,
  was: Read,
  to: 'gone' | 'bin',
  how: Omit<How<'trash_item'>, 'kind'> = {},
): Promise<{ id: string } | undefined> {
  const kept = was.kind !== 'text' || (await versionKept(path, was.text))
  if (to === 'bin' || !kept || was.kind === 'unread')
    return (await over(invokeArriving, 'trash_item', { path, kind: 'note', ...how }, seenOf(was))).made
  await deletedOver(invokeArriving, path, wasOf(was))
}
export function saidElsewhere(path: string, text: string, to = windows): void {
  to.say('words', to.alone ? { path } : { path, text })
}
export function answered<T>(paths: readonly string[], act: () => Promise<T>): Promise<T> {
  let acting: Promise<T> | undefined
  return turnsAt(paths, (turn) => turn.write(() => (acting = act()))).catch((error: unknown) => {
    if (acting && error instanceof Unanswered) return acting
    throw error
  })
}
export async function removeTaking(path: string, read?: Read): Promise<void> {
  await answered([path], async () => deletedOver(invoke, path, wasOf(read ?? (await look(path)))))
}
export const binTaking = (path: string, read: Read, how: How<'trash_item'>) =>
  answered([path], async () => (await over(invoke, 'trash_item', { path, ...how }, seenOf(read))).made)
export type Taken = 'next' | 'refuse'
export async function writeNoteNew(path: string, content: string, taken: Taken): Promise<string | null> {
  const filed = asFiled(path, content)
  const made = landedAt(path, await invoke('write_note', { path, content: filed, was: { fresh: path, taken } }))
  if (made === null) return null
  unawaited(copiesBeside(path, filed, invoke))
  saidElsewhere(made, content)
  return made
}
export async function writeStaged(path: string, content: string | Uint8Array): Promise<string | null> {
  const was = { fresh: path, taken: 'next' as const }
  if (typeof content === 'string') return landedAt(path, await invoke('write_note', { path, content, was }))
  return landedAt(path, await invoke('write_bytes', { path, bytes: content, was }))
}
export function landedAt(fresh: string, answer: Took): string | null {
  const took = tookOr(answer)
  if (!took) return null
  if (took.made === undefined) throw new Error(`${fresh} was not said to be made`)
  return joinPath(folderOf(fresh), took.made)
}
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
export async function padGone(accountId: string, root: string, look: Read): Promise<void> {
  pads().change((all) => without(all, accountId))
  await removeTaking(joinPath(root, PAD_NOTE), look)
  await invoke('remove_empty_folder', { path: root })
}
export async function padsHome(): Promise<string> {
  return joinPath((await invoke('spaces_root')).replace(/^\/$/, ''), `${KEPT_HOME}/.pads`)
}
