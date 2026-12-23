import { frontMatter } from '@orden/markdown/front-matter'
import { createSubscriber } from 'svelte/reactivity'
import { decodeTarget } from '@orden/markdown/links'
import { folderOf } from './space-paths'
import { assetUrl, joinPath } from './tauri'
import { fetchInTime } from './timing'

export const BASE: string = import.meta.env.VITE_ORDEN_API ?? 'https://orden.so'
const KEPT = /^(?:https?:)?\/\/(?:www\.|api\.)?(?:nibeditor\.com|orden\.so)\/i\/([\da-f]{64}(?:\.\w+)?)$/i
const AFAR = /^([a-z]+:)?\/\//i
const HOMES = (BASE ? [BASE] : ['', (globalThis as { location?: Location }).location?.origin ?? '']).map((one) =>
  one.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
)
const OWN = new RegExp(`^(?:${HOMES.join('|')})/i/([\\da-f]{64}(?:\\.\\w+)?)$`, 'i')
const keptName = (read: string): string | undefined => KEPT.exec(read)?.[1] ?? OWN.exec(read)?.[1]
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
const HELD = new Map<string, string>()
const BYTES = new Map<string, Blob>()
const PINNED = new Set<string>()
const NOTES = new Map<string, string>()
const MOVED = new Set<() => void>()
let drawnAt = 0
const told = createSubscriber((update) => onPicturesMoved(update))
const HELD_HASH = /(?:^|\/)i\/([\da-f]{64})(?:\.\w+)?$/i
const MOST_HELD = 200
const AGAIN_AFTER = 30_000
const PENDING = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
type Fetcher = (hash: string) => Promise<Blob | null>
let fetcher: Fetcher | null = null
let ready: () => boolean = () => false
const asking = new Map<string, Promise<Blob | null>>()
const missed = new Map<string, number>()
export function fetchPicturesWith(given: Fetcher | null, able: () => boolean = () => true): void {
  fetcher = given
  ready = able
  missed.clear()
  picturesMoved()
}
function held(key: string, bytes: Blob, pinned: boolean): string {
  const known = HELD.get(key)
  if (pinned) PINNED.add(key)
  if (known) return known
  const url = URL.createObjectURL(bytes)
  HELD.set(key, url)
  BYTES.set(key, bytes)
  for (const [old, address] of HELD) {
    if (HELD.size <= MOST_HELD) break
    if (PINNED.has(old) || NOTES.has(address)) continue
    HELD.delete(old)
    BYTES.delete(old)
    URL.revokeObjectURL(address)
  }
  return url
}
export function holdPicture(hash: string, bytes: Blob): string {
  return held(hash.toLowerCase(), bytes, true)
}
function heldUrl(key: string): string | null {
  const url = HELD.get(key)
  if (url === undefined) return null
  HELD.delete(key)
  HELD.set(key, url)
  return url
}
export function heldPicture(src: string): string | null {
  told()
  if (!HELD.size) return null
  const hash = HELD_HASH.exec(decodeTarget(src).replace(/[?#].*$/, ''))?.[1]
  return hash ? heldUrl(hash.toLowerCase()) : null
}
function asked(key: string): Promise<Blob | null> {
  const going = asking.get(key)
  if (going) return going
  const ask = fetcher
  const answer = (ask ? ask(key) : Promise.resolve(null))
    .catch(() => null)
    .then((bytes) => {
      asking.delete(key)
      if (!bytes) {
        missed.set(key, Date.now())
        if (ask) picturesMoved()
        return null
      }
      missed.delete(key)
      held(key, bytes, false)
      picturesMoved()
      return bytes
    })
  asking.set(key, answer)
  return answer
}
function wanted(hash: string): string | null {
  told()
  const key = hash.toLowerCase()
  const known = heldUrl(key)
  if (known) return known
  if (!fetcher || !ready()) return null
  const when = missed.get(key)
  if (when !== undefined && Date.now() - when < AGAIN_AFTER) return null
  void asked(key)
  return PENDING
}
export async function pictureBytes(src: string): Promise<Blob | null> {
  const read = decodeTarget(src).replace(/[?#].*$/, '')
  const kept = keptName(read)
  const hash = (kept ?? HELD_HASH.exec(read)?.[1])?.split('.')[0]?.toLowerCase()
  if (hash && (kept || HELD.has(hash))) {
    const known = BYTES.get(hash)
    if (known) return known
    if (fetcher && ready()) return await asked(hash)
  }
  const response = await fetchInTime(src).catch(() => null)
  return response?.ok ? await response.blob() : null
}
export function markPicture(hash: string, note: string | null): void {
  const url = HELD.get(hash.toLowerCase())
  if (!url || (NOTES.get(url) ?? null) === note) return
  if (note === null) NOTES.delete(url)
  else NOTES.set(url, note)
  picturesMoved()
}
export const pictureNote = (address: string): string | null => NOTES.get(address) ?? null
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
