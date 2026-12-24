import { type Call, onDisk, type Place, Refused, writableAt, writerOf } from '../../agent-verbs/src/api'
import { revOf } from '../../agent-docs/src/api'
import { type Changed, changeText, type Make } from '../../file-writes/src/api'
import { fileThere, type Reached } from '../../platform/src/api'
import { readable, unlocked } from '../../reader-verbs/src/api'
import { workspace } from '../../workspace/src/api'
import { notes } from './docs'

export interface Named {
  place: Place
  relative: string
  tab?: string
}
export interface Judged extends Named {
  reached: Reached | null
}
export function at({ place, relative, tab }: Named) {
  return { path: relative, space: place.space.id, ...(tab === undefined ? {} : { tab }) }
}
export class Writing {
  readonly #judged: Readonly<Judged>
  private constructor(judged: Judged) {
    this.#judged = Object.freeze(judged)
    Object.freeze(this)
  }
  static async of(call: Call, note: Named): Promise<Writing> {
    if (note.tab !== undefined) return new Writing({ ...note, reached: null })
    const path = onDisk(note.place, note.relative)
    unlocked(path, note.relative)
    writableAt(note.place, path)
    const reached = await readable(call, path, note.relative).catch(async (error: unknown) => {
      if (await fileThere(path)) throw error
      return null
    })
    return new Writing({ ...note, reached })
  }
  get judged(): Judged {
    return { ...this.#judged }
  }
}
export const writing = (call: Call, note: Named) => Writing.of(call, note)
export const judgedNote = (note: Writing): Judged => note.judged
export async function revNow({ judged }: Writing): Promise<string> {
  if (judged.tab === undefined && judged.reached === null) return revOf('')
  return (await notes.readNote(at(judged), judged.reached, [])).rev
}
export const noteWritten = (call: Call, note: Writing, text: string, ifRev: string) =>
  notes.writeNote(writerOf(call), at(note.judged), text, ifRev, call.over)
export const noteEdited = (call: Call, note: Writing, edits: unknown, ifRev?: string) =>
  notes.editNote(writerOf(call), at(note.judged), edits, ifRev, call.over)
export const noteChanged = (call: Call, note: Writing, make: (text: string) => string) =>
  notes.changeNote(writerOf(call), at(note.judged), make, call.over)
export async function fileChanged(note: Writing, make: Make, keep = false): Promise<Changed> {
  const { place, relative } = note.judged
  const wrote = await changeText(workspace, onDisk(place, relative), make, { keep })
  if (wrote.kind === 'left') throw new Refused('no_such_file', `${relative} could not be read`)
  return wrote
}
