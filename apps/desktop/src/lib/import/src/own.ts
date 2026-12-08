import { isHousekeeping } from '@orden/markdown/housekeeping'
import { findLinks } from '@orden/markdown/links'
import { folderOf } from '../../platform/src/api'
import { isNoteFile } from './folder'
import { isHidden, nameKey } from './names'
import type { FormatId } from './plan'
import { joined } from './rewrite'
import type { Source } from './sources'

const FOLDERS_OF_NOTES: ReadonlySet<FormatId> = new Set([
  'obsidian',
  'markdown',
  'bear',
  'craft',
  'logseq',
  'onenote',
  'apple-notes',
])
export async function ownSources(format: FormatId, sources: readonly Source[]): Promise<Source[]> {
  const kept = sources.filter((one) => !isHousekeeping(one.path))
  if (!FOLDERS_OF_NOTES.has(format)) return kept
  const linked = await hiddenButLinked(kept)
  return kept.filter((one) => !isHidden(one.path) || linked.has(one))
}
async function hiddenButLinked(sources: readonly Source[]): Promise<ReadonlySet<Source>> {
  const hidden = new Map(sources.filter((one) => isHidden(one.path)).map((one) => [nameKey(one.path), one]))
  const linked = new Set<Source>()
  if (!hidden.size) return linked
  const notes = sources.filter((one) => isNoteFile(one.path) && !isHidden(one.path))
  for (const note of notes) {
    const text = await note.text().catch(() => '')
    for (const { target } of findLinks(text, true)) {
      const places = [joined(folderOf(note.path), target), joined('', target)].map(nameKey)
      const found = places.flatMap((one) => hidden.get(one) ?? hidden.get(`${one}.md`) ?? [])[0]
      if (!found || linked.has(found)) continue
      linked.add(found)
      if (isNoteFile(found.path)) notes.push(found)
    }
  }
  return linked
}
