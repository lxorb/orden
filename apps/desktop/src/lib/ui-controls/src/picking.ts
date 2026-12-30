import type { PickedFile } from '@orden/contracts'
import { foldName } from '@orden/markdown/links'
import { freeName } from '@orden/markdown/paths'
import { chooseFiles } from './choose-files'
import { fileBytes, invoke, joinPath, nameOf } from '../../platform/src/api'
import { caughtFiles, type CaughtFiles } from '../../ui-kit/src/api'

export function tidyPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '')
}
export function pickFiles(): Promise<PickedFile[]> {
  return chooseFiles({ multiple: true })
}
export function pickFolder(): Promise<PickedFile[]> {
  return chooseFiles({ multiple: true, folder: true })
}
export async function droppedFiles(transfer: DataTransfer | null): Promise<PickedFile[]> {
  return transfer ? filesUnder(caughtFiles(transfer)) : []
}
export async function filesUnder({ entries, loose }: CaughtFiles): Promise<PickedFile[]> {
  if (!entries.length) return loose
  const found: PickedFile[] = []
  for (const entry of entries) await walk(entry, found)
  return found.length ? found : loose
}
export async function filesAtPaths(paths: readonly string[]): Promise<{ files: PickedFile[]; whole: boolean }> {
  const tops = new Set<string>()
  const found = paths.map(async (path) => {
    const top = freeName(nameOf(path), (one) => tops.has(foldName(one)))
    tops.add(foldName(top))
    const inside = await invoke('dropped_files', { path }).catch(() => ({ files: [], whole: false }))
    if (!inside) return { files: [fileAt(path, top)], whole: true }
    return { files: inside.files.map((one) => fileAt(joinPath(path, one), `${top}/${one}`)), whole: inside.whole }
  })
  const all = await Promise.all(found)
  return { files: all.flatMap(({ files }) => files), whole: all.every(({ whole }) => whole) }
}
const fileAt = (path: string, under: string): PickedFile => ({
  name: nameOf(under),
  ...(under.includes('/') ? { webkitRelativePath: under } : {}),
  arrayBuffer: async () => (await fileBytes(path)).slice().buffer,
})
const DEEPEST = 12
async function walk(entry: FileSystemEntry, found: PickedFile[], depth = 0) {
  if (depth > DEEPEST) return
  if (entry.isFile) {
    const file = await asFile(entry as FileSystemFileEntry)
    if (file) found.push(named(file, tidyPath(entry.fullPath)))
    return
  }
  for (const child of await children(entry as FileSystemDirectoryEntry)) {
    await walk(child, found, depth + 1)
  }
}
function asFile(entry: FileSystemFileEntry): Promise<File | null> {
  return new Promise((resolve) => entry.file(resolve, () => resolve(null)))
}
async function children(entry: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = entry.createReader()
  const all: FileSystemEntry[] = []
  for (let more = true; more;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve) => reader.readEntries(resolve, () => resolve([])))
    all.push(...batch)
    more = batch.length > 0
  }
  return all
}
function named(file: File, path: string): PickedFile {
  return {
    name: file.name,
    webkitRelativePath: path,
    size: file.size,
    lastModified: file.lastModified,
    slice: (start, end) => file.slice(start, end),
    arrayBuffer: () => file.arrayBuffer(),
  }
}
