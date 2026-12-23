import { UNKNOWN_TYPE } from './mime'
import { invoke, isNative } from './tauri'

export function fromBase64(base64: string): Uint8Array {
  const native = (Uint8Array as { fromBase64?: (text: string) => Uint8Array }).fromBase64
  return native ? native(base64) : fromBinary(atob(base64.replace(/\s+/g, '')))
}
function fromBinary(binary: string): Uint8Array {
  const bytes = new Uint8Array(binary.length)
  for (let at = 0; at < binary.length; at++) bytes[at] = binary.charCodeAt(at)
  return bytes
}
export function toBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000
  let binary = ''
  for (let at = 0; at < bytes.length; at += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(at, at + CHUNK))
  }
  return btoa(binary)
}
export async function sha256(data: string | Uint8Array | ArrayBuffer): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer> | ArrayBuffer)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
export function parseDataUri(uri: string): { mime: string; bytes: Uint8Array } | null {
  const match = /^data:([^;,]*)([^,]*),([\s\S]*)$/i.exec(uri)
  if (!match) return null
  const [, mime = '', how = '', body = ''] = match
  return {
    mime: mime === '' ? UNKNOWN_TYPE : mime,
    bytes: /;base64$/i.test(how) ? fromBase64(body) : fromBinary(unescaped(body)),
  }
}
const unescaped = (text: string): string =>
  text
    .replace(/[^\0-\x7f]+/g, encodeURIComponent)
    .replace(/%([\da-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
export const pageBytes = async (page: string | Blob): Promise<Uint8Array> =>
  typeof page === 'string' ? new TextEncoder().encode(page) : new Uint8Array(await page.arrayBuffer())
export async function fileBytes(path: string): Promise<Uint8Array> {
  if (isNative) return new Uint8Array(await invoke<ArrayBuffer>('read_file', { path }))
  return await decoded(await invoke<string>('read_asset', { path }))
}
const PIECE = 4 * 1024 * 1024
export async function fileHash(path: string): Promise<string> {
  const { sha256: hashing } = await import('@noble/hashes/sha2.js')
  const hash = hashing.create()
  for (let start = 0; ; start += PIECE) {
    const piece = new Uint8Array(await invoke<ArrayBuffer>('read_file', { path, start, most: PIECE }))
    hash.update(piece)
    if (piece.length < PIECE) return [...hash.digest()].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  }
}
export const decoded = (uri: string): Promise<Uint8Array> =>
  Promise.resolve(uri).then((one) => parseDataUri(one)?.bytes ?? new Uint8Array())
export function wordsHash(text: string): string {
  const words = text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text
  let hash = 0x811c9dc5
  for (let at = 0; at < words.length; at++) {
    hash ^= words.charCodeAt(at)
    hash = Math.imul(hash, 0x01000193)
  }
  return `${String(words.length)}:${(hash >>> 0).toString(36)}`
}
