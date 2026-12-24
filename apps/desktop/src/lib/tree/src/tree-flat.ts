import type { Entry } from '@orden/contracts'
import { folderNote, nestedIn } from './folder-notes'

export interface FlatRow {
  entry: Entry
  depth: number
  position: number
  size: number
}
export const standsOpen = (entry: Entry, isOpen: (path: string) => boolean): boolean =>
  entry.is_dir && isOpen(entry.path) && nestedIn(entry).length > 0
export const anyOpen = (tree: Entry | null, isOpen: (path: string) => boolean): boolean =>
  tree?.children.some((child) => standsOpen(child, isOpen)) ?? false
export function flatRows(tree: Entry | null, isOpen: (path: string) => boolean): FlatRow[] {
  const out: FlatRow[] = []
  if (!tree) return out
  const walk = (entry: Entry, depth: number) => {
    const own = depth > 0 ? folderNote(entry) : null
    const children = own ? entry.children.filter((child) => child.path !== own.path) : entry.children
    for (const [index, child] of children.entries()) {
      out.push({ entry: child, depth, position: index + 1, size: children.length })
      if (standsOpen(child, isOpen)) walk(child, depth + 1)
    }
  }
  walk(tree, 0)
  return out
}
export function heldRows(entry: Entry, isOpen: (path: string) => boolean): number {
  if (!entry.is_dir) return 0
  let count = 0
  for (const child of nestedIn(entry)) {
    count += 1
    if (standsOpen(child, isOpen)) count += heldRows(child, isOpen)
  }
  return count
}
export function rowIndex(rows: readonly FlatRow[]): Map<string, number> {
  const at = new Map<string, number>()
  for (const [index, row] of rows.entries()) at.set(row.entry.path, index)
  return at
}
