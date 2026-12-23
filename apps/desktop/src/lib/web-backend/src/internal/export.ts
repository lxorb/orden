import type { DialogAnswer } from '@orden/contracts'
import { diskPath } from '@orden/markdown/disk-names'
import type { ItemMeta } from '@orden/sync-core'
import { invoke as crate } from '../../../crate/src/api'
import { invoke, joinPath, mustRead } from '../../../platform/src/api'
import { mountOf } from './roots'

interface Listed {
  path: string
  is_dir: boolean
  children?: Listed[]
}
async function filesOf(root: string): Promise<{ path: string; read: () => Promise<Uint8Array> }[]> {
  const kept = mountOf(root)
  if (kept) {
    const folder = kept.mount.folder
    return (await folder.list()).flatMap(({ path, entry }) =>
      entry.key
        ? [
            {
              path,
              read: async () => {
                const bytes = await folder.read(path)
                if (!bytes) throw new Error(`${path} could not be read`)
                return bytes
              },
            },
          ]
        : [],
    )
  }
  const tree = await crate<Listed>('read_tree', {
    root,
    options: { every: true, papers: true, showHidden: false },
  })
  const base = root.replace(/\\/g, '/').replace(/\/+$/, '')
  const out: { path: string; read: () => Promise<Uint8Array> }[] = []
  const walk = (node: Listed) => {
    for (const child of node.children ?? []) {
      if (child.is_dir) walk(child)
      else {
        out.push({
          path: child.path.replace(/\\/g, '/').slice(base.length + 1),
          read: async () => new Uint8Array(await crate<ArrayBuffer>('read_file', { path: child.path })),
        })
      }
    }
  }
  walk(tree)
  const inbox = joinPath(root, '.Inbox.md')
  if (await mustRead('file_stamp', { path: inbox }, crate)) {
    out.push({
      path: '.Inbox.md',
      read: async () => new Uint8Array(await crate<ArrayBuffer>('read_file', { path: inbox })),
    })
  }
  return out
}
async function freeFolder(picked: string, name: string): Promise<string> {
  const taken = (path: string) => crate<boolean>('path_taken', { path }).catch(() => true)
  const first = joinPath(picked, name)
  if (!(await taken(first))) return first
  for (let counter = 2; ; counter += 1) {
    const one = joinPath(picked, `${name} ${String(counter)}`)
    if (!(await taken(one))) return one
  }
}
type MetaOf = (path: string) => ItemMeta | null
export type LeftOut = (path: string) => boolean
const strict = new TextDecoder('utf-8', { fatal: true })
async function bytesOut(file: { path: string; read: () => Promise<Uint8Array> }, metaOf: MetaOf) {
  const bytes = await file.read()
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
  const into = await freeFolder(picked, name)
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
