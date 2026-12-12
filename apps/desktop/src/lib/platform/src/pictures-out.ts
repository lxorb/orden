import { pictureBytes } from './images'
import { folderOf } from './space-paths'
import { joinPath } from './tauri'
import { invokeArriving } from './writes'

const BASE: string = import.meta.env.VITE_ORDEN_API ?? 'https://orden.so'
const HOSTS = ['orden.so', 'www.orden.so', 'api.orden.so', 'nibeditor.com', 'www.nibeditor.com', 'api.nibeditor.com']
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const OWN = [...HOSTS.map((host) => `(?:https?:)?//${escaped(host)}`), escaped(BASE)].join('|')
const ADDRESS = new RegExp(`(?:${OWN})/i/([0-9a-fA-F]{64})((?:\\.[0-9a-zA-Z]+)?)(?![0-9a-zA-Z])`, 'g')
const COPY = /(?<![\w./-])(?:\.\/)?assets\/([0-9a-f]{64})((?:\.[0-9a-z]+)?)(?![0-9a-z./])/gi
const HOLDS_PICTURES = /\.(md|markdown|mdown|mkd|canvas)$/i
const holdsPictures = (path: string): boolean => HOLDS_PICTURES.test(path)
export const writtenOut = (text: string): string =>
  text.replace(ADDRESS, (_whole, hash: string, ending: string) => `assets/${hash.toLowerCase()}${ending}`)
export const readIn = (text: string): string =>
  text.replace(COPY, (_whole, hash: string, ending: string) => `${BASE}/i/${hash.toLowerCase()}${ending}`)
function copiesIn(disk: string): string[] {
  return [...new Set([...disk.matchAll(COPY)].map((match) => `${(match[1] ?? '').toLowerCase()}${match[2] ?? ''}`))]
}
const looked = new Set<string>()
async function fill(notePath: string, disk: string): Promise<void> {
  const folder = joinPath(folderOf(notePath), 'assets')
  for (const name of copiesIn(disk)) {
    const target = joinPath(folder, name)
    if (looked.has(target)) continue
    looked.add(target)
    if (await invokeArriving<boolean>('file_there', { path: target }).catch(() => true)) continue
    const bytes = await pictureBytes(`${BASE}/i/${name}`).catch(() => null)
    if (!bytes) {
      looked.delete(target)
      continue
    }
    await invokeArriving('create_folder', { path: folder, arrived: true }).catch(() => undefined)
    await invokeArriving('write_bytes', { path: target, bytes: new Uint8Array(await bytes.arrayBuffer()) }).catch(
      () => {
        looked.delete(target)
      },
    )
  }
}
export function goingOut(path: string, text: string): string {
  if (!holdsPictures(path)) return text
  const disk = writtenOut(text)
  if (disk !== text) void fill(path, disk)
  return disk
}
export function comingIn(path: string, disk: string): string {
  if (!holdsPictures(path)) return disk
  const text = readIn(disk)
  if (text !== disk) void fill(path, disk)
  return text
}
