import { decodeStateVector, encodeStateVector } from 'yjs'
import type { RoomNews } from './wire'

export type Framed = string | number | boolean | null | Uint8Array | readonly unknown[] | object
const VERSION = 1
const PART = '$part'
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function lifted(value: unknown, parts: Uint8Array[]): unknown {
  if (value instanceof Uint8Array) {
    parts.push(value)
    return { [PART]: parts.length - 1 }
  }
  if (Array.isArray(value)) return value.map((one: unknown) => lifted(one, parts))
  if (typeof value !== 'object' || value === null) return value
  const out: Record<string, unknown> = {}
  for (const [key, one] of Object.entries(value)) {
    if (one !== undefined) out[key] = lifted(one, parts)
  }
  return out
}
function lowered(value: unknown, part: (at: number) => Uint8Array | undefined): unknown {
  if (Array.isArray(value)) return value.map((one: unknown) => lowered(one, part))
  if (!isRecord(value)) return value
  const keys = Object.keys(value)
  if (keys.length === 1 && keys[0] === PART) {
    const at = value[PART]
    return typeof at === 'number' ? part(at) : undefined
  }
  const out: Record<string, unknown> = {}
  for (const [key, one] of Object.entries(value)) out[key] = lowered(one, part)
  return out
}
export function frame(value: Framed): Uint8Array {
  const parts: Uint8Array[] = []
  const header = new TextEncoder().encode(JSON.stringify(lifted(value, parts)))
  const size = 1 + 4 + header.length + 4 + parts.reduce((sum, part) => sum + 4 + part.length, 0)
  const out = new Uint8Array(size)
  const view = new DataView(out.buffer)
  let at = 0
  out[at] = VERSION
  at += 1
  view.setUint32(at, header.length)
  at += 4
  out.set(header, at)
  at += header.length
  view.setUint32(at, parts.length)
  at += 4
  for (const part of parts) {
    view.setUint32(at, part.length)
    at += 4
    out.set(part, at)
    at += part.length
  }
  return out
}
export function unframe(bytes: Uint8Array): unknown {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const fits = (at: number, length: number) => at + length <= bytes.length
  if (!fits(0, 5) || bytes[0] !== VERSION) return null
  const headerLength = view.getUint32(1)
  let at = 5
  if (!fits(at, headerLength + 4)) return null
  let header: unknown
  try {
    header = JSON.parse(
      new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes.subarray(at, at + headerLength)),
    )
  } catch {
    return null
  }
  at += headerLength
  const count = view.getUint32(at)
  at += 4
  const starts: number[] = []
  for (let part = 0; part < count; part++) {
    if (!fits(at, 4)) return null
    const length = view.getUint32(at)
    at += 4
    if (!fits(at, length)) return null
    starts.push(at)
    at += length
  }
  const part = (one: number) => {
    const from = starts[one]
    return from === undefined ? undefined : bytes.subarray(from, from + view.getUint32(from - 4))
  }
  return at === bytes.length ? lowered(header, part) : null
}
const ACK = 100
const EPOCH = 101
export function ackFrame(seq: number, sv: Uint8Array, gone: Uint8Array = new Uint8Array()): Uint8Array {
  const out = new Uint8Array(1 + 8 + sv.length + gone.length)
  out[0] = ACK
  new DataView(out.buffer).setFloat64(1, seq)
  out.set(sv, 9)
  out.set(gone, 9 + sv.length)
  return out
}
export function epochFrame(epoch: number, epochBase: string): Uint8Array {
  const body = new TextEncoder().encode(JSON.stringify({ epoch, epochBase }))
  const out = new Uint8Array(1 + body.length)
  out[0] = EPOCH
  out.set(body, 1)
  return out
}
function ackIn(bytes: Uint8Array): RoomNews | null {
  const seq = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getFloat64(1)
  if (!Number.isSafeInteger(seq) || seq < 0) return null
  const sv = encodeStateVector(decodeStateVector(bytes.subarray(9)))
  const gone = bytes.slice(9 + sv.length)
  return { t: 'ack', seq, sv, ...(gone.length ? { gone } : {}) }
}
export function roomNews(bytes: Uint8Array): RoomNews | null {
  if (bytes[0] !== ACK && bytes[0] !== EPOCH) return null
  try {
    if (bytes[0] === ACK) return ackIn(bytes)
    const body: unknown = JSON.parse(
      new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes.subarray(1)),
    )
    if (!isRecord(body)) return null
    const { epoch, epochBase } = body
    if (typeof epoch !== 'number' || !Number.isSafeInteger(epoch) || epoch < 0) return null
    if (typeof epochBase !== 'string') return null
    return { t: 'epoch', epoch, epochBase }
  } catch {
    return null
  }
}
