import type { Entry } from '@orden/contracts'
import { folderOf, isMarkdownPath, nameOf, withinSpace, withoutExtension, joinPath } from '../../platform/src/api'
import { entryAt } from './tree-edits'

const INDEX = /^_?index$/i
export const folderFor = (note: string): string => withoutExtension(note)
export const folderNotePath = (folder: string): string => joinPath(folder, `${nameOf(folder)}.md`)
export const isFolderNote = (note: string): boolean =>
  isMarkdownPath(note) && nameOf(folderOf(note)) === nameOf(withoutExtension(note))
export function folderNote(entry: Entry): Entry | null {
  if (!entry.is_dir) return null
  const notes = entry.children.filter((child) => !child.is_dir && isMarkdownPath(child.name))
  return (
    notes.find((child) => withoutExtension(child.name) === entry.name) ??
    notes.find((child) => INDEX.test(withoutExtension(child.name))) ??
    null
  )
}
export function nestedIn(entry: Entry): readonly Entry[] {
  const own = folderNote(entry)
  return own ? entry.children.filter((child) => child.path !== own.path) : entry.children
}
export function noteToNest(tree: Entry | null, folder: string): string | null {
  const here = entryAt(tree, folderOf(folder))
  if (!here || here.children.some((child) => child.is_dir && child.path === folder)) return null
  const note = here.children.find(
    (child) => !child.is_dir && isMarkdownPath(child.name) && folderFor(child.path) === folder,
  )
  return note?.path ?? null
}
export function unnesting(entry: Entry): { note: string; into: string; folder: string } | null {
  const own = folderNote(entry)
  if (!own || !isFolderNote(own.path) || entry.children.length > 1) return null
  return { note: own.path, into: folderOf(entry.path), folder: entry.path }
}
export const linkedFiles = (tree: Entry | null, root: string, rows: readonly string[]): string[] =>
  rows.flatMap((row) => {
    const entry = entryAt(tree, row)
    const file = entry?.is_dir ? (folderNote(entry)?.path ?? folderNotePath(row)) : row
    const inside = withinSpace(root, file)
    return inside === null ? [] : [inside]
  })
