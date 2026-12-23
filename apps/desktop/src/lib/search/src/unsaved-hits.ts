import { workspace } from '../../workspace/src/api'
import { type NoteDoc, isDraft } from '../../documents/src/api'
import type { Hit, Matcher } from '@orden/scan/search/match'

export function unsavedHits(matcher: Matcher, space: string | null, most: number): Hit[] {
  const seen = new Set<NoteDoc>()
  const out: Hit[] = []
  for (const tab of workspace.tabs) {
    const note = tab.note
    if (seen.has(note) || note.kind !== 'note' || !isDraft(note)) continue
    if (workspace.spaceOf(note) !== space) continue
    seen.add(note)
    const found = matcher.hits(
      { path: `unsaved:${note.key}`, relative: note.shown, name: note.shown, body: note.latest },
      most - out.length,
    )
    out.push(...found.map((hit) => ({ ...hit, tab: tab.id })))
  }
  return out
}
