import type { Stamp } from '@orden/bases/scan'
import type { scans } from './scans'

export const KEEP = '.keep'
export const AT_ONCE = 256 * 1024
export const MARK = '\uFEFF'
export const unmarked = (words: string): string => (words.startsWith(MARK) ? words.slice(1) : words)
export async function readWords(root: string, paths: readonly string[]): Promise<(string | null)[]> {
  const { invoke } = await import('../../../crate/src/api')
  const words: (string | null)[] = []
  while (words.length < paths.length)
    words.push(...(await invoke('read_words', { root, paths: paths.slice(words.length) })))
  return words
}
export interface FileRow {
  path: string
  content: string
  modified: number
  created: number
}
export interface StatRow {
  path: string
  modified: number
  created: number
  size?: number
  turn?: string
}
export type Learnt = Required<Omit<StatRow, 'created'>>
export interface Reads {
  stats: (root?: string) => Promise<StatRow[]>
  learn?(found: readonly Learnt[]): Promise<void>
  scans?: Omit<typeof scans, 'forget'>
  version: () => Promise<unknown>
  words: {
    paths(root?: string): Promise<string[]>
    at(paths: readonly string[]): Promise<FileRow[]>
  }
  pictures(root?: string): Promise<string[]>
}
export const stampOf = ({ modified, created, size = 0, turn }: StatRow): Stamp => ({
  size,
  mtime: modified,
  ctime: created,
  ...(turn ? { mark: turn } : {}),
})
