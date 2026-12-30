import { unturned } from '@orden/markdown/note-name'
const encoder = new TextEncoder()
export const A_DAY = 24 * 60 * 60 * 1000
export function now(): number {
  return Date.now()
}
export function newId(): string {
  return crypto.randomUUID()
}
export function byteLength(text: string): number {
  return encoder.encode(text).length
}
export function hexOf(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
export function base64Of(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192))
  return btoa(text)
}
export function base64UrlOf(bytes: Uint8Array): string {
  return base64Of(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))
}
export async function digestOf(data: string | BufferSource): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? encoder.encode(data) : data))
}
export async function sha256(data: string | BufferSource): Promise<string> {
  return hexOf(await digestOf(data))
}
const HASH = /^[a-f0-9]{64}$/
export function isHash(value: unknown): value is string {
  return typeof value === 'string' && HASH.test(value)
}
function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length))
}
export function randomToken(): string {
  return hexOf(randomBytes(32))
}
export function randomCode(): string {
  const limit = 1_000_000
  const ceiling = Math.floor(0xffffffff / limit) * limit
  for (;;) {
    const view = new DataView(randomBytes(4).buffer)
    const value = view.getUint32(0)
    if (value < ceiling) return String(value % limit).padStart(6, '0')
  }
}
export function equals(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let difference = 0
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return difference === 0
}
export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase()
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
export function isEmail(email: string): boolean {
  return EMAIL.test(email) && email.length <= 254
}
export const NAME_LIMIT = 60
export function cleanPersonName(given: string): string {
  return unturned(given)
    .replace(/\s+/g, ' ')
    .replace(/\p{Cc}/gu, '')
    .trim()
}
