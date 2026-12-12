import { type Call, onDisk, type Place, writableAt, writerOf } from '../../agent-verbs/src/api'
import { writeFile } from '../../file-writes/src/api'
import { fileThere } from '../../platform/src/api'
import { readable, type Reached, unlocked } from '../../reader-verbs/src/api'
import { notes } from './docs'

export interface Named {
  place: Place
  relative: string
  tab?: string
}
declare const made: unique symbol
export type Writing = Named & { readonly [made]: true; readonly reached: Reached | null }
export function at({ place, relative, tab }: Named) {
  return { path: relative, space: place.space.id, ...(tab === undefined ? {} : { tab }) }
}
export async function writing(call: Call, note: Named): Promise<Writing> {
  if (note.tab !== undefined) return { ...note, reached: null } as Writing
  const path = onDisk(note.place, note.relative)
  unlocked(path, note.relative)
  writableAt(note.place, path)
  const reached = await readable(call, path, note.relative).catch(async (error: unknown) => {
    if (await fileThere(path)) throw error
    return null
  })
  return { ...note, reached } as Writing
}
export const noteWritten = (call: Call, note: Writing, text: string, ifRev?: string) =>
  notes.writeNote(writerOf(call), at(note), text, ifRev, call.deadline)
export const noteEdited = (call: Call, note: Writing, edits: unknown, ifRev?: string) =>
  notes.editNote(writerOf(call), at(note), edits, ifRev, call.deadline)
export const fileWritten = (note: Writing, words: string) => writeFile(onDisk(note.place, note.relative), words)
