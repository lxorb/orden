import { type OpenHow, syncStore } from '@orden/contracts'
import { type NoteDoc, type OpenDocuments, unixLines } from '../../documents/src/api'
import { nameOf, readText } from '../../platform/src/api'
import { loadUnwritten } from '../../session/src/api'

interface Binds {
  readonly documents: readonly NoteDoc[]
  readonly opened: OpenDocuments
  showTab(note: NoteDoc, how: OpenHow): unknown
}
type MergedOver = Awaited<ReturnType<typeof loadUnwritten>>['mergedOver']
function wordsOf(guest: NoteDoc, now: string, mergedOver: MergedOver | null): string | null {
  if (!guest.dirty) return now
  const unsent = guest.unsent()
  return mergedOver && guest.kind === 'note' && 'read' in unsent ? mergedOver(unsent.read, guest.latest, now) : null
}
export async function boundAgain(ws: Binds, path: string, how: OpenHow): Promise<boolean> {
  const id = syncStore()?.idOf(path)
  const guest = id ? ws.documents.find((one) => one.shared === id && one.path === null) : undefined
  const text = guest ? await readText(path) : null
  if (!guest || text === null) return false
  const mergedOver = guest.dirty ? (await loadUnwritten()).mergedOver : null
  const now = ws.opened.at(path)?.latest ?? unixLines(text)
  const words = wordsOf(guest, now, mergedOver)
  if (words === null) return false
  const note = ws.opened.make({ kind: guest.wants, path, name: nameOf(path), text, dirty: false })
  ws.opened.show(note, guest)
  if (words !== now) note.replace(words)
  ws.showTab(note, how)
  return true
}
