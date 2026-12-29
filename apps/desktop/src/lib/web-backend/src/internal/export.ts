import { type DialogAnswer, mustTake } from '@orden/contracts'
import { diskPath } from '@orden/markdown/disk-names'
import { isPlaneTarget, namesOnly } from '@orden/markdown/links'
import type { ItemMeta } from '@orden/sync-core'
import { invoke as crate } from '../../../crate/src/api'
import { invoke, joinPath, utf8Of } from '../../../platform/src/api'
import { unmarked } from '../web/reads'
import { below, type Found, freeIn, isTheirs, notRead } from './bytes'
import { mountOf } from './roots'

interface Out extends Found {
  read: () => Promise<Uint8Array | null>
}
async function insideOf(root: string): Promise<{ all: Out[]; unread: string[] }> {
  const folder = mountOf(root)?.mount.folder
  if (folder) {
    const all = (await folder.list()).map(({ path, entry }) => ({ path, dir: !entry.key }))
    return { all: all.filter(isTheirs).map((one) => ({ ...one, read: () => folder.read(one.path) })), unread: [] }
  }
  const found = await below(root, true, true)
  const { some, unread } = 'all' in found ? { some: found.all, unread: [] } : found
  const read = async (path: string) => new Uint8Array(await crate('read_file', { path: joinPath(root, path) }))
  return { all: some.map((one) => ({ ...one, read: () => read(one.path) })), unread }
}
type MetaOf = (path: string) => ItemMeta | null
export type LeftOut = (path: string, dir: boolean) => boolean
async function bytesOut(file: Out, metaOf: MetaOf) {
  const bytes = await file.read()
  if (!bytes) throw new Error(`${file.path} could not be read`)
  const note = /\.(md|markdown)$/i.test(file.path)
  if (!note && !isPlaneTarget(file.path)) return bytes
  const words = utf8Of(bytes)
  if (words === null) return bytes
  const text = unmarked(words)
  const meta = note ? metaOf(file.path) : null
  const named = namesOnly(text)
  const written = meta ? (await import('@orden/scan/own-keys')).withOwnKeys(named, meta) : named
  return written === text ? bytes : new TextEncoder().encode(written)
}
export async function exportSpaceTo(
  root: string,
  name: string,
  picked: string,
  metaOf: MetaOf = () => null,
  leftOut: LeftOut = () => false,
): Promise<string> {
  const into = await freeIn(picked, name)
  const { all, unread } = await insideOf(root)
  for (const one of all.filter(({ path, dir }) => !leftOut(path, dir))) {
    const path = joinPath(into, diskPath(one.path))
    if (one.dir) await invoke('create_folder', { path })
    else mustTake(path, await invoke('write_bytes', { path, bytes: await bytesOut(one, metaOf), was: 'none' }))
  }
  if (unread.length) throw notRead(unread)
  return into
}
export async function exportSpace(
  root: string,
  name: string,
  metaOf: MetaOf,
  leftOut: LeftOut,
  answer: DialogAnswer | undefined,
): Promise<string | null> {
  const picked = answer
    ? await answer(true)
    : await (await import('@tauri-apps/plugin-dialog')).open({ directory: true })
  if (typeof picked !== 'string') return null
  return exportSpaceTo(root, name, picked, metaOf, leftOut)
}
