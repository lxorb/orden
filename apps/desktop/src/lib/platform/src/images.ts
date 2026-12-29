import { frontMatter } from '@orden/markdown/front-matter'
import { createSubscriber } from 'svelte/reactivity'
import { decodeTarget } from '@orden/markdown/links'
import { drawable } from './mime'
import { folderOf } from './space-paths'
import { assetUrl, joinPath } from './tauri'
import { fetchInTime } from './timing'

export const BASE: string = import.meta.env.VITE_ORDEN_API ?? 'https://orden.so'
export const PICTURE_HOST = String.raw`(?:https?:)?//(?:www\.|api\.)?(?:nibeditor\.com|orden\.so)`
export const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const AFAR = /^([a-z]+:)?\/\//i
const HOMES = (BASE ? [BASE] : ['', (globalThis as { location?: Location }).location?.origin ?? '']).map(literal)
const KEPT = new RegExp(`^(?:${[PICTURE_HOST, ...HOMES].join('|')})/i/([\\da-f]{64}(?:\\.\\w+)?)$`, 'i')
const keptName = (read: string): string | undefined => KEPT.exec(read)?.[1]
export const isKeptPicture = (src: string): boolean => keptName(decodeTarget(src)) !== undefined
export const isRemote = (src: string): boolean =>
  AFAR.test(decodeTarget(src)) || src.startsWith('data:') || isKeptPicture(src)
function remoteUrl(src: string) {
  const read = decodeTarget(src)
  const kept = keptName(read)
  if (!kept) return AFAR.test(src) || src.startsWith('data:') ? src : read
  return wanted(kept.split('.')[0] ?? kept) ?? `${BASE}/i/${kept}`
}
export function foldedPath(path: string): string {
  const separator = path.includes('\\') ? '\\' : '/'
  const out: string[] = []
  for (const part of path.split(/[\\/]/)) {
    if (part === '.') continue
    if (part === '..' && out.length > 1 && out.at(-1) !== '..') out.pop()
    else out.push(part)
  }
  return out.join(separator)
}
export function imagePath(
  src: string,
  notePath?: string | null,
  source = '',
  top: string | null = null,
): string | null {
  if (isRemote(src) || !notePath) return null
  const path = decodeTarget(src)
  const root = /^\s*typora-root-url\s*:\s*(.+)$/m.exec(frontMatter(source) ?? '')?.[1]
  const from = root ? root.trim().replace(/["']/g, '') : top
  if (from && path.startsWith('/')) return foldedPath(joinPath(from, path.slice(1)))
  return foldedPath(joinPath(folderOf(notePath), path))
}
interface Picture {
  readonly url: string
  readonly bytes: Blob
  pinned: boolean
  note: string | null
}
const HELD = new Map<string, Picture>()
const MOVED = new Set<() => void>()
let drawnAt = 0
const told = createSubscriber((update) => onPicturesMoved(update))
const HELD_HASH = /(?:^|\/)i\/([\da-f]{64})(?:\.\w+)?$/i
const MOST_HELD = 200
const AGAIN_AFTER = 2_000
const AGAIN_AT_MOST = 30_000
const PENDING = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
type Fetcher = (hash: string) => Promise<Blob | null>
interface Asked {
  going: Promise<Blob | null> | null
  readonly wait: number
  due: boolean
}
interface Source {
  readonly fetch: Fetcher
  readonly able: () => boolean
  readonly asked: Map<string, Asked>
}
let account: Source | null = null
const reachable = (): Source | null => (account?.able() ? account : null)
export function fetchPicturesWith(fetch: Fetcher | null, able: () => boolean = () => true): void {
  account = fetch && { fetch, able, asked: new Map() }
  picturesMoved()
}
function held(key: string, bytes: Blob, pinned: boolean): string {
  const known = HELD.get(key)
  if (known) {
    known.pinned ||= pinned
    return known.url
  }
  const url = URL.createObjectURL(bytes)
  HELD.set(key, { url, bytes, pinned, note: null })
  for (const [old, one] of HELD) {
    if (HELD.size <= MOST_HELD) break
    if (one.pinned || one.note !== null) continue
    HELD.delete(old)
    URL.revokeObjectURL(one.url)
  }
  return url
}
export const holdPicture = (hash: string, bytes: Blob): string => held(hash.toLowerCase(), bytes, true)
function heldUrl(key: string): string | null {
  const one = HELD.get(key)
  if (!one) return null
  HELD.delete(key)
  HELD.set(key, one)
  return one.url
}
export function heldPicture(src: string): string | null {
  told()
  if (!HELD.size) return null
  const hash = HELD_HASH.exec(decodeTarget(src).replace(/[?#].*$/, ''))?.[1]
  return hash ? heldUrl(hash.toLowerCase()) : null
}
function fetched({ fetch, asked }: Source, key: string): Promise<Blob | null> {
  const one: Asked = asked.get(key) ?? { going: null, wait: 0, due: false }
  if (one.going) return one.going
  asked.set(key, one)
  one.due = false
  one.going = fetch(key)
    .then((bytes) => bytes && drawable(bytes))
    .catch(() => null)
    .then((bytes) => {
      if (bytes) {
        asked.delete(key)
        held(key, bytes, false)
      } else {
        const miss = { going: null, wait: Math.min(one.wait * 2 || AGAIN_AFTER, AGAIN_AT_MOST), due: false }
        asked.set(key, miss)
        setTimeout(() => askAgain([miss]), miss.wait)
      }
      picturesMoved()
      return bytes
    })
  return one.going
}
function askAgain(missed: Iterable<Asked>): void {
  for (const one of missed) one.due = true
  picturesMoved()
}
if ('addEventListener' in globalThis)
  globalThis.addEventListener('online', () => askAgain(account?.asked.values() ?? []))
function wanted(hash: string): string | null {
  told()
  const key = hash.toLowerCase()
  const known = heldUrl(key)
  if (known) return known
  const from = reachable()
  if (!from) return null
  const one = from.asked.get(key)
  if (!one || one.due) void fetched(from, key)
  return one?.wait ? null : PENDING
}
export async function pictureBytes(src: string): Promise<Blob | null> {
  const read = decodeTarget(src).replace(/[?#].*$/, '')
  const kept = keptName(read)
  const hash = (kept ?? HELD_HASH.exec(read)?.[1])?.split('.')[0]?.toLowerCase()
  const known = hash && HELD.get(hash)
  if (known) return known.bytes
  const from = kept && reachable()
  if (hash && from) return fetched(from, hash)
  const response = await fetchInTime(src).catch(() => null)
  return response?.ok ? await response.blob() : null
}
export function markPicture(hash: string, note: string | null): void {
  const one = HELD.get(hash.toLowerCase())
  if (!one || one.note === note) return
  one.note = note
  picturesMoved()
}
export const pictureNote = (address: string): string | null =>
  [...HELD.values()].find((one) => one.url === address)?.note ?? null
export function picturesDrawn(): number {
  told()
  return drawnAt
}
export function picturesMoved(): void {
  drawnAt += 1
  for (const listener of [...MOVED]) listener()
}
export function onPicturesMoved(listener: () => void): () => void {
  MOVED.add(listener)
  return () => MOVED.delete(listener)
}
export function imageUrl(src: string, notePath?: string | null, source = '', top: string | null = null): string {
  const held = heldPicture(src)
  if (held) return held
  if (isRemote(src)) return remoteUrl(src)
  const path = imagePath(src, notePath, source, top)
  return path ? assetUrl(path) : src
}
