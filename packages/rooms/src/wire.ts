import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import type { Awareness } from 'y-protocols/awareness'
import { applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { rule, take } from './take'

export const TEXT = 'note'
const SYNC = 0
const AWARENESS = 1
const READING = 3
const STEP1 = 0
const STEP2 = 1
const UPDATE = 2
const TOKEN = 'orden.token.'
export const subprotocol = (token: string): string => `${TOKEN}${token}`
export function tokenProtocolOf(header: string | undefined): string | null {
  const offered = (header ?? '').split(',').map((one) => one.trim())
  return offered.find((one) => one.startsWith(TOKEN)) ?? null
}
export function tokenOf(header: string | undefined): string | null {
  const carrying = tokenProtocolOf(header)
  return carrying ? carrying.slice(TOKEN.length) : null
}
function framed(kind: number, write: (encoder: encoding.Encoder) => void): Uint8Array {
  const encoder = encoding.createEncoder()
  encoding.writeVarUint(encoder, kind)
  write(encoder)
  return encoding.toUint8Array(encoder)
}
const synced = (kind: number, bytes: Uint8Array, knew?: Uint8Array): Uint8Array =>
  framed(SYNC, (encoder) => {
    encoding.writeVarUint(encoder, kind)
    encoding.writeVarUint8Array(encoder, bytes)
    if (knew) encoding.writeVarUint8Array(encoder, knew)
  })
export const syncStep1Of = (sv: Uint8Array): Uint8Array => synced(STEP1, sv)
export const syncStep1 = (doc: Y.Doc): Uint8Array => syncStep1Of(Y.encodeStateVector(doc))
export const syncStep2Of = (update: Uint8Array, knew?: Uint8Array): Uint8Array => synced(STEP2, update, knew)
export const syncUpdate = (update: Uint8Array, knew?: Uint8Array): Uint8Array => synced(UPDATE, update, knew)
export type SyncMessage =
  { kind: 'step1'; sv: Uint8Array } | { kind: 'step2' | 'update'; update: Uint8Array; knew?: Uint8Array }
export function readSync(message: Uint8Array): SyncMessage | null {
  try {
    const decoder = decoding.createDecoder(message)
    if (decoding.readVarUint(decoder) !== SYNC) return null
    const kind = decoding.readVarUint(decoder)
    const bytes = decoding.readVarUint8Array(decoder)
    if (kind === STEP1) return { kind: 'step1', sv: bytes }
    if (kind !== STEP2 && kind !== UPDATE) return null
    const knew = decoding.hasContent(decoder) ? { knew: decoding.readVarUint8Array(decoder) } : {}
    return { kind: kind === STEP2 ? 'step2' : 'update', update: bytes, ...knew }
  } catch {
    return null
  }
}
export const awarenessUpdate = (awareness: Awareness, clients: readonly number[]): Uint8Array =>
  framed(AWARENESS, (encoder) => encoding.writeVarUint8Array(encoder, encodeAwarenessUpdate(awareness, [...clients])))
export function awarenessState(awareness: Awareness): Uint8Array | null {
  const clients = [...awareness.getStates().keys()]
  return clients.length ? awarenessUpdate(awareness, clients) : null
}
export interface Room {
  mayAnnounce: (client: number) => boolean
}
export function receive(
  message: Uint8Array,
  doc: Y.Doc,
  awareness: Awareness,
  origin: unknown,
  room?: Room,
): Uint8Array | null {
  try {
    return applied(message, doc, awareness, origin, room)
  } catch {
    return null
  }
}
function applied(
  message: Uint8Array,
  doc: Y.Doc,
  awareness: Awareness,
  origin: unknown,
  room?: Room,
): Uint8Array | null {
  const decoder = decoding.createDecoder(message)
  const kind = decoding.readVarUint(decoder)
  if (kind === AWARENESS) {
    const update = decoding.readVarUint8Array(decoder)
    applyAwarenessUpdate(awareness, room ? only(update, room.mayAnnounce) : update, origin)
    return null
  }
  const sync = readSync(message)
  if (sync?.kind === 'step1') return syncStep2Of(Y.encodeStateAsUpdate(doc, sync.sv), Y.encodeStateVector(doc))
  if (!sync) return null
  if (!room) return take(doc, sync.update, origin)
  const decided = rule(doc, sync.update, origin, sync.knew)
  return decided && syncUpdate(decided)
}
function only(update: Uint8Array, kept: (client: number) => boolean): Uint8Array {
  const decoder = decoding.createDecoder(update)
  const entries: (readonly [number, number, string])[] = []
  for (let left = decoding.readVarUint(decoder); left > 0; left--) {
    const entry = [
      decoding.readVarUint(decoder),
      decoding.readVarUint(decoder),
      decoding.readVarString(decoder),
    ] as const
    if (kept(entry[0])) entries.push(entry)
  }
  const encoder = encoding.createEncoder()
  encoding.writeVarUint(encoder, entries.length)
  for (const [client, clock, state] of entries) {
    encoding.writeVarUint(encoder, client)
    encoding.writeVarUint(encoder, clock)
    encoding.writeVarString(encoder, state)
  }
  return encoding.toUint8Array(encoder)
}
const kindOf = (message: Uint8Array) => readSync(message)?.kind
export const isCatchUp = (message: Uint8Array): boolean => kindOf(message) === 'step2'
export const onlyAsks = (message: Uint8Array): boolean => kindOf(message) === 'step1'
export const isEdit = (message: Uint8Array): boolean => isCatchUp(message) || kindOf(message) === 'update'
export const readingFrame = (): Uint8Array => framed(READING, () => undefined)
export const saysReading = (message: Uint8Array): boolean => message.length === 1 && message[0] === READING
export function forget(awareness: Awareness, clients: readonly number[], origin: unknown) {
  if (clients.length) removeAwarenessStates(awareness, [...clients], origin)
  for (const client of clients) awareness.meta.delete(client)
}
export function unattended(awareness: Awareness) {
  awareness.setLocalState(null)
  const timer: unknown = awareness._checkInterval
  if (typeof timer === 'number') clearInterval(timer)
}
