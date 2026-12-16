import { portOf, WriteRefused } from '@orden/contracts'
import { invoke, log } from '../../platform/src/api'
import type { NoteDoc } from './documents.svelte'

interface Written {
  words: string
  revision: number
}
export interface Across {
  wroteHere(path: string): void
  owe(note: NoteDoc): void
  listed(): void
  writing(note: NoteDoc, path: string, write: (words: string) => Promise<unknown>): Promise<Written | null>
}
let across: Across | null = null
let acrossSoon: (() => Promise<Across>) | null = null
let fetching: Promise<Across> | null = null
export function meetAcross(one: Across) {
  across = one
}
export function fetchAcross(fetch: () => Promise<Across>) {
  acrossSoon = fetch
  fetching = null
}
export const acrossNow = (): Across | null => across
function soon(): Promise<Across> | null {
  if (!acrossSoon) return null
  fetching ??= acrossSoon().catch((error: unknown) => {
    fetching = null
    throw error
  })
  return fetching
}
export function writer(): Across | Promise<Across> {
  return across ?? soon() ?? Promise.reject(new Error('no writer for open notes'))
}
function atWriter(use: (one: Across) => void): void {
  if (across) {
    use(across)
    return
  }
  void soon()?.then(use, () => undefined)
}
export const wroteHere = (path: string): void => atWriter((one) => one.wroteHere(path))
const arrivedLane = (note: NoteDoc, content: string) => {
  if (!note.arrivedOnly(content)) return null
  const lane = portOf('writes.arrived')
  return lane.ok ? lane.value : null
}
export const downFor =
  (note: NoteDoc, path: string) =>
  (content: string): Promise<unknown> =>
    arrivedLane(note, content)?.now(path, content) ?? invoke('write_note', { path, content })
export function refusedSave(path: string | null, error: unknown): boolean {
  if (!(error instanceof WriteRefused)) return false
  log('warn', `save: ${path ?? 'a draft'} - ${error.message}`)
  return true
}
export function writeEdited(
  note: NoteDoc,
  path: string,
  knew: string | null,
  first: () => Promise<unknown> = () => Promise.resolve(),
): Promise<string | null> {
  note.onDisk = knew
  note.dirty = true
  const down = downFor(note, path)
  return first()
    .then(writer)
    .then((found) => found.writing(note, path, down))
    .then(
      (written) => {
        if (written === null) return null
        note.dirty = note.revision !== written.revision
        return written.words
      },
      (error: unknown) => {
        if (refusedSave(path, error)) return null
        log('error', `save: ${path} - ${String(error)}`)
        atWriter((one) => one.owe(note))
        return null
      },
    )
}
