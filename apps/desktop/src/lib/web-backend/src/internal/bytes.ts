import { type Entry, sentWas, tookOr, type Was, wasOf } from '@orden/contracts'
import { HOUSEKEEPING_FOLDERS, isHousekeeping } from '@orden/markdown/housekeeping'
import { invoke } from '../../../crate/src/api'
import { asRead, joinPath, mustRead, utf8Of } from '../../../platform/src/api'
import { MOST_NOTE_BYTES } from '../web/commands'
import { readWords } from '../web/reads'
import { readsAsText } from '../web/store'
import type { Arriving, InternalBytes, Piece } from './folder'

export async function fromDisk(path: string): Promise<Uint8Array> {
  const bytes = new Uint8Array(await invoke('read_file', { path }))
  const filed = readsAsText(path) && bytes.byteLength <= MOST_NOTE_BYTES ? utf8Of(bytes) : null
  if (filed === null) return bytes
  const read = asRead(path, filed)
  return read === filed ? bytes : new TextEncoder().encode(read)
}
export async function arrivingFrom(path: string): Promise<Arriving> {
  const stamp = await mustRead('file_stamp', { path }, invoke)
  return { bytes: await fromDisk(path), modified: stamp?.modified, made: stamp?.created }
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
  const walk = (node: Entry): Found[] => {
    if (node.unlisted) unread.push(node.path)
    return node.children.flatMap((child) => {
      const one = { path: child.path.replace(/\\/g, '/').slice(base.length + 1), dir: child.is_dir }
      return onlyTheirs && !isTheirs(one) ? [] : [one, ...walk(child)]
    })
  }
  const found = walk(await invoke('read_tree', { root, options }))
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
    if (!(await invoke('path_taken', { path }))) return path
  }
}
export const overOwn = (was: Was) => sentWas(was) as { token?: string } | 'none'
export function folderBytes(folder: string): InternalBytes {
  const at = (key: string) => joinPath(folder, `.entries/${key}`)
  const slot = (one: 0 | 1) => joinPath(folder, `.index.${String(one)}.json`)
  const gone = (path: string) => async (error: unknown) => {
    if (await invoke('file_there', { path }).catch(() => true)) throw error
    return null
  }
  const bytesAt = (path: string, piece?: Piece) =>
    invoke('read_file', { path, ...piece }).then((bytes) => new Uint8Array(bytes), gone(path))
  const look = async (path: string) => {
    const read = await invoke('look_note', { path })
    if (read.kind === 'unread' && !read.token) throw new Error(`${path} cannot be opened`)
    return read
  }
  return {
    readText: async (key) => {
      const read = await look(at(key))
      return read.kind === 'text' ? read.text : null
    },
    readTexts: (keys) => readWords(joinPath(folder, '.entries'), keys),
    async rewrite(from, key, text) {
      await invoke('copy_path', { from: at(from), to: at(key) })
      const was = overOwn(wasOf(await look(at(key))))
      if (!tookOr(await invoke('write_note', { path: at(key), content: text, was }))) return null
      const made = await mustRead('file_stamp', { path: at(key) }, invoke)
      if (!made) throw new Error(`${at(key)} went as it was written`)
      return made.len
    },
    read: (key, piece) => bytesAt(at(key), piece),
    write: (key, bytes) => invoke('write_own', { path: at(key), bytes }),
    remove: (key) => invoke('delete_own', { path: at(key) }),
    slot: (one) => look(slot(one)),
    async writeSlot(one, text, was) {
      const write = { path: slot(one), bytes: new TextEncoder().encode(text), was: overOwn(was) }
      return tookOr(await invoke('write_bytes', write)) !== null
    },
    where: at,
  }
}
