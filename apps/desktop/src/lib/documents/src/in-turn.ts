import { portOf, type Was, WriteRefused } from '@orden/contracts'
import { folderOf, invoke, log, onDisk, writeNoteOver } from '../../platform/src/api'
import type { NoteDoc } from './documents.svelte'

interface Written {
  words: string
  revision: number
}
export interface Across {
  wroteHere(path: string): Promise<unknown>
  listed(): void
  writing(note: NoteDoc, path: string, write: (words: string, was: Was) => Promise<unknown>): Promise<Written | null>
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
function atWriter(use: (one: Across) => Promise<unknown>): Promise<unknown> {
  if (across) return use(across)
  return soon()?.then(use, () => undefined) ?? Promise.resolve()
}
export const wroteHere = (path: string): Promise<unknown> => atWriter((one) => one.wroteHere(path))
const arrivedLane = (note: NoteDoc, content: string) => {
  if (!note.arrivedOnly(content)) return null
  const lane = portOf('writes.arrived')
  return lane.ok ? lane.value : null
}
export const downFor =
  (note: NoteDoc, path: string) =>
  async (content: string, was: Was): Promise<unknown> => {
    const lane = arrivedLane(note, content)
    if (lane) return lane.now(path, content)
    const folder = folderOf(path)
    if (was === 'none' && !(await onDisk(folder))) await invoke('create_folder', { path: folder })
    return writeNoteOver(path, content, was)
  }
export function refusedSave(path: string | null, error: unknown): boolean {
  if (!(error instanceof WriteRefused)) return false
  log('warn', `save: ${path ?? 'a draft'} - ${error.message}`)
  return true
}
