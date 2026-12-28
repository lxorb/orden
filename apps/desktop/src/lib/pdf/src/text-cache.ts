import { sameFile } from '@orden/contracts'
import { isNumber, isRecord, isString, invoke, type Reached, quietly, parsed } from '../../platform/src/api'

const ALL_PAPERS = 16_000_000
export interface PaperText {
  path: string
  hash: string
  modified: number
  mark?: string | undefined
  pages: [number, string][]
  characters: number
}
export type AsSeen = Pick<PaperText, 'modified' | 'mark'>
const seen = ({ modified, mark }: AsSeen) => ({ mtime: modified, mark })
export const sameAsSeen = (was: AsSeen, now: AsSeen): boolean => sameFile(seen(was), seen(now))
export interface PaperFile {
  path: string
  size: number
}
const isPages = (value: unknown): value is [number, string][] =>
  Array.isArray(value) &&
  value.every((one) => Array.isArray(one) && one.length === 2 && isNumber(one[0]) && isString(one[1]))
const isPaperText = (value: unknown): value is PaperText =>
  isRecord(value) &&
  isString(value.path) &&
  isString(value.hash) &&
  isNumber(value.modified) &&
  (value.mark === undefined || isString(value.mark)) &&
  isNumber(value.characters) &&
  isPages(value.pages)
const isPaperFile = (value: unknown): value is PaperFile =>
  isRecord(value) && isString(value.path) && isNumber(value.size)
export async function paperFiles(): Promise<PaperFile[]> {
  const found = await invoke('list_paper_texts').catch(quietly)
  if (!Array.isArray(found)) return []
  return found.filter(isPaperFile).sort((one, other) => one.size - other.size)
}
export async function paperText(path: Reached, hash?: string): Promise<PaperText | null> {
  const text = await invoke('read_paper_text', { path }).catch(quietly)
  if (!isString(text) || !text) return null
  const found = parsed(text)
  return isPaperText(found) && (hash === undefined || found.hash === hash) ? found : null
}
export async function keepPaperText(record: PaperText): Promise<void> {
  const content = JSON.stringify(record)
  await invoke('write_paper_text', { path: record.path, content }).catch(quietly)
  const files = await paperFiles()
  let held = files.reduce((sum, one) => sum + one.size, 0)
  for (const file of files.reverse()) {
    if (held <= ALL_PAPERS) return
    if (file.path === record.path) continue
    await forgetPaperText(file.path)
    held -= file.size
  }
}
export async function forgetPaperText(path: string): Promise<void> {
  await invoke('write_paper_text', { path, content: '' }).catch(quietly)
}
