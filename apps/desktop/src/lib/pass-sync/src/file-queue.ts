import { count, eachIn, nullable, type Of, orNull, shaped, string, where } from '@orden/pass/shape'
import type { Change, Meta } from './local'

const waitingIn = orNull(
  shaped({
    item: string,
    file: string,
    parts: where(count, (parts) => parts >= 1),
    gone: nullable(string),
    refused: (value) => (typeof value === 'string' ? value : undefined),
  }),
)
export type FileWaiting = Of<typeof waitingIn>
export interface QueueRows {
  read(key: string): Promise<unknown>
}
const WAITING = 'files-waiting'
const same = (a: FileWaiting, b: FileWaiting) => a.item === b.item && a.file === b.file && a.gone === b.gone
export async function waitingFiles(rows: QueueRows): Promise<FileWaiting[]> {
  return eachIn(await rows.read(WAITING), waitingIn)
}
export async function refusedUploads(rows: QueueRows, item: string): Promise<ReadonlyMap<string, string>> {
  const waiting = await waitingFiles(rows)
  return new Map(waiting.flatMap((one) => (one.item === item && one.refused ? [[one.file, one.refused] as const] : [])))
}
export async function unsentFiles(rows: QueueRows, item: string): Promise<ReadonlySet<string>> {
  const waiting = await waitingFiles(rows)
  return new Set(waiting.filter((one) => one.item === item && one.gone === null).map((one) => one.file))
}
export async function forgottenUploads(
  rows: QueueRows,
  item: string,
  files: readonly string[],
): Promise<Pick<Change, 'dropFiles' | 'meta'>> {
  if (!files.length) return {}
  const left = (one: FileWaiting) => one.item !== item || one.gone !== null || !files.includes(one.file)
  return {
    dropFiles: files.map((file) => ({ item, file })),
    meta: [await changed(rows, (all) => all.filter(left))],
  }
}
async function changed(rows: QueueRows, next: (all: FileWaiting[]) => FileWaiting[]): Promise<Meta> {
  const after = next(await waitingFiles(rows))
  return [WAITING, after.length ? after : null]
}
export function queuedUploads(rows: QueueRows, item: string, files: ReadonlyMap<string, number>): Promise<Meta> {
  return changed(rows, (all) => [...all, ...[...files].map(([file, parts]) => ({ item, file, parts, gone: null }))])
}
export function queuedUpload(rows: QueueRows, item: string, file: string, parts: number): Promise<Meta> {
  return queuedUploads(rows, item, new Map([[file, parts]]))
}
export function settledWaiting(rows: QueueRows, done: FileWaiting): Promise<Meta> {
  return changed(rows, (all) => all.filter((one) => !same(one, done)))
}
export function renamedWaiting(rows: QueueRows, one: FileWaiting, file: string): Promise<Meta> {
  return changed(rows, (all) => all.map((it) => (same(it, one) ? { ...it, file } : it)))
}
export function refusedWaiting(rows: QueueRows, one: FileWaiting, refused: string): Promise<Meta> {
  return changed(rows, (all) => all.map((it) => (same(it, one) ? { ...it, refused } : it)))
}
export async function forgottenAttachment(
  rows: QueueRows,
  vault: string,
  item: string,
  file: string,
): Promise<Pick<Change, 'dropFiles' | 'meta'>> {
  const waiting = await changed(rows, (all) => {
    const upload = all.some((one) => one.item === item && one.file === file && one.gone === null)
    const rest = all.filter((one) => !(one.item === item && one.file === file))
    return upload ? rest : [...rest, { item, file, parts: 1, gone: vault }]
  })
  return { dropFiles: [{ item, file }], meta: [waiting] }
}
export async function forgottenItemFiles(
  rows: QueueRows,
  items: Iterable<string>,
  copied: readonly FileWaiting[] = [],
): Promise<Required<Pick<Change, 'dropFiles' | 'meta'>>> {
  const gone = new Set(items)
  if (!gone.size && !copied.length) return { dropFiles: [], meta: [] }
  const waiting = await changed(rows, (all) => [
    ...all.filter((one) => one.gone !== null || !gone.has(one.item)),
    ...copied,
  ])
  return { dropFiles: [...gone].map((item) => ({ item })), meta: [waiting] }
}
