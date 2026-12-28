import type { Entry } from '@orden/contracts'
import { api, type By } from '../../accounts/src/api'

export async function notesOf(token: By, spaceId: string): Promise<Map<string, { id: string; hash: string }>> {
  const out = new Map<string, { id: string; hash: string }>()
  for (let since = 0; ;) {
    const page = await api.changes(token, spaceId, since)
    for (const note of page.notes) {
      if (note.deleted) out.delete(note.path)
      else out.set(note.path, { id: note.id, hash: note.hash })
    }
    if (!page.more) return out
    if (page.cursor <= since) throw new Error(`the notes of ${spaceId} stop at ${String(since)}`)
    since = page.cursor
  }
}
export function filesOf(folder: Entry): Entry[] {
  if (folder.unlisted) throw new Error(`${folder.path} did not list`)
  return folder.children.flatMap((child) => (child.is_dir ? filesOf(child) : [child]))
}
