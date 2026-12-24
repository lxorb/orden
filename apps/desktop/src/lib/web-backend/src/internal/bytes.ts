import { type Read, sentWas, type WroteOver } from '@orden/contracts'
import { HOUSEKEEPING_FOLDERS, isHousekeeping } from '@orden/markdown/housekeeping'
import { invoke } from '../../../crate/src/api'
import { asRead, joinPath, mustRead } from '../../../platform/src/api'
import { MOST_NOTE_BYTES } from '../web/commands'
import { readsAsText } from '../web/store'
import type { Arriving, InternalBytes, Piece } from './folder'

const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
function isWords(bytes: Uint8Array): boolean {
  try {
    strict.decode(bytes)
    return bytes.byteLength <= MOST_NOTE_BYTES
  } catch {
    return false
  }
}
export async function fromDisk(path: string): Promise<Uint8Array> {
  const bytes = new Uint8Array(await invoke<ArrayBuffer>('read_file', { path }))
  if (!readsAsText(path) || !isWords(bytes)) return bytes
  const filed = strict.decode(bytes)
  const read = asRead(path, filed)
  return read === filed ? bytes : new TextEncoder().encode(read)
}
export async function arrivingFrom(path: string): Promise<Arriving> {
  const stamp = await mustRead('file_stamp', { path }, invoke)
  return { bytes: await fromDisk(path), modified: stamp?.modified, made: stamp?.created }
}
interface Listed {
  path: string
  is_dir: boolean
  unlisted?: boolean
  children?: Listed[]
}
export interface Found {
  path: string
  dir: boolean
}
export type Below = { all: Found[] } | { some: Found[]; unread: string[] }
export const isTheirs = ({ path, dir }: Found): boolean => !isHousekeeping(dir ? `${path}/` : path)
export async function below(root: string, showHidden: boolean, onlyTheirs = false): Promise<Below> {
  const without = onlyTheirs ? [...HOUSEKEEPING_FOLDERS] : []
  const options = { every: true, papers: true, showHidden, without }
  const unread: string[] = []
  const base = root.replace(/\\/g, '/').replace(/\/+$/, '')
  const walk = (node: Listed): Found[] => {
    if (node.unlisted) unread.push(node.path)
    return (node.children ?? []).flatMap((child) => {
      const one = { path: child.path.replace(/\\/g, '/').slice(base.length + 1), dir: child.is_dir }
      return onlyTheirs && !isTheirs(one) ? [] : [one, ...walk(child)]
    })
  }
  const found = walk(await invoke<Listed>('read_tree', { root, options }))
  return unread.length ? { some: found, unread } : { all: found }
}
export const notRead = (paths: readonly string[]) => new Error(`${paths.join(', ')} could not be read`)
export function whole(found: Below): Found[] {
  if ('all' in found) return found.all
  throw notRead(found.unread)
}
export async function contents(root: string, beside: readonly string[]): Promise<Below> {
  const found = await below(root, false)
  const out = 'all' in found ? found.all : found.some
  for (const path of ['.Inbox.md', ...beside]) {
    if (await mustRead('file_stamp', { path: joinPath(root, path) }, invoke)) out.push({ path, dir: false })
  }
  return found
}
export async function freeIn(folder: string, name: string): Promise<string> {
  for (let counter = 1; ; counter += 1) {
    const path = joinPath(folder, counter === 1 ? name : `${name} ${String(counter)}`)
    if (!(await invoke<boolean>('path_taken', { path }))) return path
  }
}
export function folderBytes(folder: string): InternalBytes {
  const at = (key: string) => joinPath(folder, `.entries/${key}`)
  const slot = (one: 0 | 1) => joinPath(folder, `.index.${String(one)}.json`)
  const gone = (path: string) => async (error: unknown) => {
    if (await invoke<boolean>('file_there', { path }).catch(() => true)) throw error
    return null
  }
  const bytesAt = (path: string, piece?: Piece) =>
    invoke<ArrayBuffer>('read_file', { path, ...piece }).then((bytes) => new Uint8Array(bytes), gone(path))
  const look = async (path: string) => {
    const read = await invoke<Read>('look_note', { path })
    if (read.kind === 'unread' && !read.token) throw new Error(`${path} cannot be opened`)
    return read
  }
  return {
    readText: async (key) => {
      const read = await look(at(key))
      return read.kind === 'text' ? read.text : null
    },
    async rewrite(from, key, text) {
      await invoke('copy_path', { from: at(from), to: at(key) })
      if ((await invoke<WroteOver>('write_note', { path: at(key), content: text })) === 'changed') return null
      const made = await mustRead('file_stamp', { path: at(key) }, invoke)
      if (!made) throw new Error(`${at(key)} went as it was written`)
      return made.len
    },
    read: (key, piece) => bytesAt(at(key), piece),
    write: (key, bytes) => invoke<undefined>('write_bytes', { path: at(key), bytes }),
    remove: (key) => invoke<undefined>('delete_note', { path: at(key) }),
    slot: (one) => look(slot(one)),
    async writeSlot(one, text, was) {
      const write = { path: slot(one), bytes: new TextEncoder().encode(text), was: sentWas(was) }
      return (await invoke<WroteOver>('write_bytes', write)) !== 'changed'
    },
    where: at,
  }
}
