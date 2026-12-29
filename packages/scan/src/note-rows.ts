import type { Row } from '@orden/bases'
import { type NoteRead, rowOf, type SpaceAt } from '@orden/bases/rows'
import type { Stamp } from '@orden/bases/scan'
import { frontMatter } from '@orden/markdown/front-matter'
import { type ScannedNote, scanNote } from './scan-note'

export const readOf = (note: ScannedNote): NoteRead => ({
  path: note.path,
  front: note.front ?? null,
  stamp: note.stamp ?? null,
  tags: note.tags,
  links: note.links,
})
export interface NoteHeld {
  stamp?: Stamp
  meta?: Readonly<Record<string, string>> | null | undefined
}
export function noteRowOf(space: SpaceAt, path: string, content: string, held: NoteHeld = {}): Row {
  const stamp = held.stamp ?? { size: content.length, mtime: 0, ctime: 0 }
  const read = readOf({ ...scanNote(path, content), front: frontMatter(content), stamp })
  return rowOf(space, { ...read, meta: held.meta ?? null })
}
