import { ChangedSince, sentWas, unawaited, wasOf, type Read, type Was, type WroteOver } from '@orden/contracts'
import { pictureBytes } from './images'
import { fileThere } from './root-there'
import { internal, isNative, joinPath } from './tauri'
import { invoke, invokeArriving } from './writes'
import { folderOf } from './space-paths'
import { Unanswered } from './locks'
import { waited } from './timing'
import { oneWriteAt, turnsAt, windows } from './windows'

const BASE: string = import.meta.env.VITE_ORDEN_API ?? 'https://orden.so'
const HOSTS = ['orden.so', 'www.orden.so', 'api.orden.so', 'nibeditor.com', 'www.nibeditor.com', 'api.nibeditor.com']
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const OWN = [...HOSTS.map((host) => `(?:https?:)?//${escaped(host)}`), escaped(BASE)].join('|')
const ADDRESS = new RegExp(`(?:${OWN})/i/([0-9a-fA-F]{64})((?:\\.[0-9a-zA-Z]+)?)(?![0-9a-zA-Z])`, 'g')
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
function copiesIn(path: string, text: string): string[] {
  const found = [...asFiled(path, text).matchAll(COPY)]
  if (!found.length || !hasFilesBeside(path)) return []
  return [...new Set(found.map(([, hash = '', ending = '']) => `${hash.toLowerCase()}${ending}`))]
}
type Call = <T>(command: string, args: Record<string, unknown>) => Promise<T>
export const lookThrough = (call: Call, path: string, raw = false): Promise<Read> =>
  call<Read>('look_note', raw ? { path, raw } : { path }).catch((): Read => ({ kind: 'unread' }))
export async function look(path: string, raw = false): Promise<Read> {
  const read = await lookThrough(invoke, path, raw)
  return read.kind === 'text' ? { ...read, text: asRead(path, read.text) } : read
}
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
  if (was !== undefined && answer === 'changed') throw new ChangedSince(args.path)
  return answer as T
}
const seenOf = (read: Read): Was | undefined =>
  read.kind === 'unread' && read.token === undefined ? undefined : wasOf(read)
async function noteOver(send: Call, path: string, content: string, was?: Was, how: Sent = {}): Promise<unknown> {
  const landed = await over<unknown>(send, 'write_note', { path, content: asFiled(path, content), ...how }, was)
  if (landed !== null || how.taken === undefined) unawaited(picturesBeside(path, content, send))
  return landed
}
export const writeNoteOver = (path: string, content: string, was: Was | undefined): Promise<unknown> =>
  was === 'none' ? writeNoteMade(path, content) : noteOver(invoke, path, content, was)
const folderFor = (send: Call, path: string, how: Sent = {}): Promise<unknown> =>
  send('create_folder', { path: folderOf(path), ...how }).catch(() => undefined)
async function writeNoteMade(path: string, content: string): Promise<unknown> {
  await folderFor(invoke, path)
  return noteOver(invoke, path, content, 'none')
}
export async function writeBytesOver(send: Call, path: string, bytes: Uint8Array, was: Was, how: Sent = {}) {
  if (was === 'none') await folderFor(send, path, how)
  return over<null>(send, 'write_bytes', { path, bytes, ...how }, was)
}
export const deletedOver = (send: Call, path: string, was: Was) => over<null>(send, 'delete_note', { path }, was)
export async function writeArrivedOver(path: string, content: string, was: Was, how: Sent = {}): Promise<unknown> {
  if (was === 'none') await folderFor(invokeArriving, path, { arrived: true })
  return noteOver(invokeArriving, path, content, was, { ...how, arrived: true })
}
const beside = new Set<string>()
async function pictureBeside(send: Call, target: string, name: string): Promise<void> {
  if (await fileThere(target)) return
  const bytes = await pictureBytes(`${BASE}/i/${name}`)
  if (!bytes) throw new Error(`${name} could not be fetched`)
  const how = send === invokeArriving ? { arrived: true } : {}
  await writeBytesOver(send, target, new Uint8Array(await bytes.arrayBuffer()), 'none', how)
}
export async function picturesBeside(path: string, text: string, send: Call = invoke): Promise<void> {
  for (const name of copiesIn(path, text)) {
    const target = joinPath(folderOf(path), `assets/${name}`)
    if (beside.has(target)) continue
    beside.add(target)
    await pictureBeside(send, target, name).catch(() => beside.delete(target))
  }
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
export type Onto = 'there' | 'any'
export const writeTaking = (path: string, content: string, onto: Onto): Promise<void> =>
  oneWriteAt(path, async (turn) => {
    const read = await look(path)
    if (read.kind === 'gone' && onto === 'there') throw new ChangedSince(path)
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
  const landed = await noteOver(invoke, path, content, undefined, { fresh: path, taken })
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
