import { unixLines } from '@orden/contracts'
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
const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
export function utf8Of(bytes: Uint8Array): string | null {
  try {
    return strict.decode(bytes)
  } catch {
    return null
  }
}
const WIDE = { '255,254': 'utf-16le', '254,255': 'utf-16be' } as Record<string, string | undefined>
export function textIn(bytes: Uint8Array): string | null {
  try {
    const words = new TextDecoder(WIDE[bytes.slice(0, 2).join()] ?? 'utf-8', { fatal: true }).decode(bytes)
    return words.includes('\0') ? null : words
  } catch {
    return null
  }
}
const hexOf = (bytes: Uint8Array): string => [...bytes].map((one) => one.toString(16).padStart(2, '0')).join('')
export async function sha256(data: string | Uint8Array | ArrayBuffer): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer> | ArrayBuffer)
  return hexOf(new Uint8Array(digest))
}
export function parseDataUri(uri: string): { mime: string; bytes: Uint8Array } | null {
  const match = /^data:([^;,]*)([^,]*),([\s\S]*)$/i.exec(uri)
  if (!match) return null
  const [, mime = '', how = '', body = ''] = match
  const binary = unescaped(body)
  return {
    mime: mime === '' ? UNKNOWN_TYPE : mime,
    bytes: /;\s*base64\s*$/i.test(how) ? fromBase64(binary) : fromBinary(binary),
  }
}
const unescaped = (text: string): string =>
  text
    .replace(/[^\0-\x7f]+/g, encodeURIComponent)
    .replace(/%([\da-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
export async function fileBytes(path: string, most?: number): Promise<Uint8Array> {
  if (isNative) return new Uint8Array(await invoke('read_file', { path, ...(most && { most }) }))
  return await decoded(await invoke('read_asset', { path }))
}
const PIECE = 4 * 1024 * 1024
export async function fileHash(path: string): Promise<string> {
  const { sha256: hashing } = await import('@noble/hashes/sha2.js')
  const hash = hashing.create()
  for (let start = 0; ; start += PIECE) {
    const piece = new Uint8Array(await invoke('read_file', { path, start, most: PIECE }))
    hash.update(piece)
    if (piece.length < PIECE) return hexOf(hash.digest())
  }
}
export const decoded = (uri: string): Promise<Uint8Array> =>
  Promise.resolve(uri).then((one) => parseDataUri(one)?.bytes ?? new Uint8Array())
export function wordsHash(text: string): string {
  const words = unixLines(text)
  let hash = 0x811c9dc5
  for (let at = 0; at < words.length; at++) {
    hash ^= words.charCodeAt(at)
    hash = Math.imul(hash, 0x01000193)
  }
  return `${String(words.length)}:${(hash >>> 0).toString(36)}`
}
export function marksOf(lines: readonly string[]): string[] {
  const said = lines.map((text) => (text.trim() ? wordsHash(text) : ''))
  const all = new Map<string, number>()
  const nth = said.map((one) => {
    all.set(one, (all.get(one) ?? 0) + 1)
    return all.get(one)
  })
  return said.map((one, at) => one && [one, nth[at], all.get(one)].join('/'))
}
