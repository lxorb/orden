import { isNumber, isRecord, isString, invoke, type Reached } from '../../platform/src/api'

const ALL_PAPERS = 16_000_000
export interface PaperText {
  path: string
  hash: string
  modified: number
  pages: [number, string][]
  characters: number
}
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
  isNumber(value.characters) &&
  isPages(value.pages)
const isPaperFile = (value: unknown): value is PaperFile =>
  isRecord(value) && isString(value.path) && isNumber(value.size)
export async function paperFiles(): Promise<PaperFile[]> {
  const found = await invoke<unknown>('list_paper_texts').catch(() => null)
  if (!Array.isArray(found)) return []
  return found.filter(isPaperFile).sort((one, other) => one.size - other.size)
}
export async function paperText(path: Reached, hash?: string): Promise<PaperText | null> {
  const text = await invoke<unknown>('read_paper_text', { path }).catch(() => '')
  if (!isString(text) || !text) return null
  try {
    const found: unknown = JSON.parse(text)
    return isPaperText(found) && (hash === undefined || found.hash === hash) ? found : null
  } catch {
    return null
  }
}
export async function keepPaperText(record: PaperText): Promise<void> {
  const content = JSON.stringify(record)
  await invoke('write_paper_text', { path: record.path, content }).catch(() => undefined)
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
  await invoke('write_paper_text', { path, content: '' }).catch(() => undefined)
}
