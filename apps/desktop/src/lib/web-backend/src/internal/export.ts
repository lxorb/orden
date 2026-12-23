import type { DialogAnswer } from '@orden/contracts'
import { diskPath } from '@orden/markdown/disk-names'
import type { ItemMeta } from '@orden/sync-core'
import { invoke as crate } from '../../../crate/src/api'
import { invoke, joinPath } from '../../../platform/src/api'
import { contents, freeIn } from './bytes'
import { mountOf } from './roots'

interface Out {
  path: string
  read: () => Promise<Uint8Array | null>
}
async function filesOf(root: string): Promise<Out[]> {
  const folder = mountOf(root)?.mount.folder
  if (folder) {
    const files = (await folder.list()).filter(({ entry }) => entry.key)
    return files.map(({ path }) => ({ path, read: () => folder.read(path) }))
  }
  const files = (await contents(root, [])).filter((one) => !one.dir)
  return files.map(({ path }) => ({
    path,
    read: async () => new Uint8Array(await crate<ArrayBuffer>('read_file', { path: joinPath(root, path) })),
  }))
}
type MetaOf = (path: string) => ItemMeta | null
export type LeftOut = (path: string) => boolean
const strict = new TextDecoder('utf-8', { fatal: true })
async function bytesOut(file: Out, metaOf: MetaOf) {
  const bytes = await file.read()
  if (!bytes) throw new Error(`${file.path} could not be read`)
  if (!/\.(md|markdown)$/i.test(file.path)) return bytes
  const meta = metaOf(file.path)
  if (!meta) return bytes
  const { withOwnKeys } = await import('@orden/scan/own-keys')
  let text: string
  try {
    text = strict.decode(bytes)
  } catch {
    return bytes
  }
  const written = withOwnKeys(text, meta)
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
  const files = (await filesOf(root)).filter((file) => !leftOut(file.path))
  for (const file of files) {
    const path = joinPath(into, diskPath(file.path))
    await invoke('write_bytes', { path, bytes: await bytesOut(file, metaOf) })
  }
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
