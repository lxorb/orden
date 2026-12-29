import { pictureName } from '@orden/markdown/pictures-written'
import {
  drawable,
  fileBytes,
  folderOf,
  imagePath,
  invoke,
  joinPath,
  onDisk,
  withinSpace,
} from '../../platform/src/api'

export interface FoundPicture {
  bytes: Uint8Array
  inside: string | null
}
const MOST_PICTURE_BYTES = 24 * 1024 * 1024
const SNIFFED: readonly [string, (bytes: Uint8Array) => boolean][] = [
  ['image/png', (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47],
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/gif', (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46],
  ['image/webp', (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP'],
  ['image/avif', (b) => ascii(b, 4, 8) === 'ftyp' && /^avi[fs]$/.test(ascii(b, 8, 12))],
  ['image/bmp', (b) => b[0] === 0x42 && b[1] === 0x4d],
  ['image/svg+xml', (b) => /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg\b/i.test(ascii(b, 0, 512))],
]
const EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
  'image/svg+xml': 'svg',
}
function ascii(bytes: Uint8Array, from: number, to: number): string {
  return String.fromCharCode(...bytes.subarray(from, to))
}
export function pictureType(bytes: Uint8Array): string | null {
  return SNIFFED.find(([, is]) => is(bytes))?.[0] ?? null
}
export async function pictureFile(given: Uint8Array, name: string): Promise<File | string> {
  const file = await drawable(new File([given.slice().buffer], name))
  const bytes = new Uint8Array(await file.arrayBuffer())
  const type = pictureType(bytes)
  if (type === null) return `${name} is not a picture`
  if (bytes.byteLength > MOST_PICTURE_BYTES) return `${name} is larger than 24 MB`
  const stem = name.replace(/\.[a-z\d]{1,5}$/i, '') || 'picture'
  return new File([bytes], `${stem}.${EXTENSIONS[type] ?? 'png'}`, { type })
}
const ABSOLUTE = /^(?:[a-z]:[\\/]|[\\/])/i
type FileFor = (name: string, note: string | null) => string | null
async function inSpace(root: string, note: string | null, target: string, fileFor: FileFor): Promise<string | null> {
  const name = pictureName(target)
  const tried = new Set<string>()
  const candidates = [
    ABSOLUTE.test(target) && withinSpace(root, target) !== null ? target : null,
    ABSOLUTE.test(target) ? null : imagePath(target, note),
    joinPath(root, target.replace(/^[\\/]+/, '')),
    joinPath(root, `assets/${name}`),
    note === null ? null : joinPath(folderOf(note), `assets/${name}`),
  ]
  for (const one of candidates) {
    if (one === null || tried.has(one) || withinSpace(root, one) === null) continue
    tried.add(one)
    if ((await onDisk(one)) === 'there') return one
  }
  const found = fileFor(name, note)
  return found !== null && withinSpace(root, found) !== null ? found : null
}
export async function workPicture(target: string): Promise<Uint8Array | null> {
  const bytes = await invoke('agent_work_picture', { target }).catch(() => null)
  return bytes?.byteLength ? new Uint8Array(bytes) : null
}
export async function findPicture(
  root: string,
  note: string | null,
  target: string,
  fileFor: FileFor,
): Promise<FoundPicture | null> {
  const inside = await inSpace(root, note, target, fileFor)
  const bytes = inside === null ? null : await fileBytes(inside).catch(() => null)
  if (bytes?.byteLength) return { bytes, inside }
  const work = await workPicture(target)
  return work ? { bytes: work, inside: null } : null
}
