import { todoNotes } from '@orden/contracts'
import { openOwn } from '../../platform/src/api'

export const noteLink = (name: string): string =>
  `orden://open?path=${encodeURIComponent(name.split(/[#|]/)[0]?.trim() ?? name)}`
export async function openNote(name: string): Promise<void> {
  const notes = todoNotes()
  if (notes) await notes.open(name)
  else await openOwn(noteLink(name))
}
