import { SCRATCHPAD_TAB } from '../../agent-docs/src/api'
import { type Call, onDisk, wordsAt, writerOf } from '../../agent-verbs/src/api'
import { type Place, readable, Refused, unlocked } from '../../reader-verbs/src/api'
import { type Changed, changeText, type Make } from '../../file-writes/src/api'
import { fileThere, type Reached } from '../../platform/src/api'
import { pad } from '../../scratchpad/src/api'
import { workspace } from '../../workspace/src/api'
import { notes } from './docs'
import { markOwn } from './own-mark'

export interface Named {
  place: Place
  relative: string
  tab?: string
}
export interface Judged extends Named {
  reached: Reached | null
}
async function whereOf({ place, relative, tab }: Named) {
  if (tab === undefined) return onDisk(place, relative)
  return tab === SCRATCHPAD_TAB ? (await pad()).where() : (workspace.tabById(tab)?.path ?? null)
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
    wordsAt(note.place, path)
    const reached = await readable(call, path, note.relative).catch(async (error: unknown) => {
      if (await fileThere(path)) throw error
      return null
    })
    return new Writing({ ...note, reached })
  }
  get judged(): Readonly<Judged> {
    return this.#judged
  }
}
async function marked<T extends { edits: number }>(call: Call, note: Writing, edited: Promise<T>): Promise<T> {
  const wrote = await edited
  if (wrote.edits) markOwn(call, () => whereOf(note.judged))
  return wrote
}
export const noteWritten = (call: Call, note: Writing, text: string, ifRev: string) =>
  marked(call, note, notes.writeNote(writerOf(call), at(note.judged), text, ifRev, call.over))
export const noteEdited = (call: Call, note: Writing, edits: unknown, ifRev: string | null) =>
  marked(call, note, notes.editNote(writerOf(call), at(note.judged), edits, ifRev ?? undefined, call.over))
export const noteChanged = (call: Call, note: Writing, make: (text: string) => string) =>
  marked(call, note, notes.changeNote(writerOf(call), at(note.judged), make, call.over))
export async function fileChanged(call: Call, note: Writing, make: Make, keep = false): Promise<Changed> {
  const { place, relative } = note.judged
  const wrote = await changeText(workspace, onDisk(place, relative), make, { keep })
  if (wrote.kind === 'left') throw new Refused('no_such_file', `${relative} could not be read`)
  if (wrote.before !== wrote.after) markOwn(call, () => whereOf(note.judged))
  return wrote
}
