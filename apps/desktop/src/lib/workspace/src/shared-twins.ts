import { type OpenHow, syncStore } from '@orden/contracts'
import type { NoteDoc, OpenDocuments } from '../../documents/src/api'
import { nameOf, readText } from '../../platform/src/api'

interface Binds {
  readonly documents: readonly NoteDoc[]
  readonly opened: OpenDocuments
  showTab(note: NoteDoc, how: OpenHow): unknown
}
export async function boundAgain(ws: Binds, path: string, how: OpenHow): Promise<boolean> {
  const id = syncStore()?.idOf(path)
  const guest = id ? ws.documents.find((one) => one.shared === id && one.path === null) : undefined
  const text = guest ? await readText(path) : null
  if (!guest || text === null) return false
  const note = ws.opened.make({ kind: guest.wants, path, name: nameOf(path), text, dirty: false })
  ws.opened.show(note, guest)
  ws.showTab(note, how)
  return true
}
