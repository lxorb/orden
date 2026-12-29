import { door } from '@orden/markdown/door'
import { invoke, isDesktop, samePath, quietly } from '../../platform/src/api'
import type { OutsideTicket } from '../../file-undo/src/api'
import type { ListingPlace, Wires } from '../../crate/src/api'
import type { Told } from '../../windows/src/api'
import { leftOf, went } from './follow'

export interface Entry {
  name: string
  kind: 'file' | 'folder' | 'link'
  folder: boolean
  size: number
  modified: number
  mark?: string
  created: number
  hidden: boolean
}
export interface Listing {
  path: string
  entries: Entry[]
  own: boolean
  cut: boolean
  refused: { path: string; said: string }[]
}
export const listFolder = (path: string): Promise<Listing> => invoke('explorer_list', { path })
export const listPlaces = (): Promise<ListingPlace[]> => invoke('explorer_places')
export const openWithSystem = (path: string): Promise<void> => invoke('explorer_open', { path })
export function hearing<K extends Told>(wire: K, heard: (said: Wires[K]) => void) {
  const listening = door(() => import('../../windows/src/api').then(({ hearHere }) => hearHere(wire, heard)))
  const quiet = () => undefined
  return (): Promise<void> => (isDesktop ? listening().then(quiet, quiet) : Promise.resolve())
}
const hearers = new Set<(folders: readonly string[]) => void>()
const hearChanges = hearing('explorer://changed', ({ folders }) => {
  for (const hear of hearers) hear(folders)
})
const ANY = ''
export function watchFolder(folder: string, changed: () => void, at = folder): () => void {
  const hear = (folders: readonly string[]) => {
    if (folders.some((one) => one === ANY || samePath(one, folder))) changed()
  }
  hearers.add(hear)
  const watched = hearChanges()
    .then(() => hearers.has(hear) && invoke('explorer_watch', { folder: at }).then(() => true))
    .catch(quietly)
  void watched.then((on) => on && hearers.has(hear) && changed())
  return () => {
    hearers.delete(hear)
    void watched.then((on) => on && invoke('explorer_unwatch', { folder: at }))
  }
}
export interface Pair {
  from: string
  to: string
}
export interface Failed {
  path: string
  why: string
}
export interface Transferred {
  done: (Pair & { stayed?: boolean })[]
  replaced: OutsideTicket[]
  skipped: string[]
  failed: Failed[]
  cancelled: boolean
}
export type Clash = 'replace' | 'skip' | 'keep'
export const makeIn = (folder: string, name: string, file: boolean): Promise<string> =>
  invoke('explorer_make', { folder, name, file })
export async function renameTo(from: string, name: string): Promise<string> {
  const to = await invoke('explorer_rename', { path: from, name })
  went([{ from, to }])
  return to
}
const gone = (paths: readonly string[]) => went(paths.map((from) => ({ from, to: null })))
const binned = (tickets: readonly OutsideTicket[]) => gone(tickets.map((one) => one.path))
export interface Trashing {
  went: OutsideTicket[]
  failed: Failed[]
  binless: string[]
}
export async function trashPaths(paths: readonly string[]): Promise<OutsideTicket[]> {
  try {
    const tickets = await invoke('explorer_trash', { paths })
    binned(tickets)
    return tickets
  } catch (error) {
    binned((error as Partial<Trashing>).went ?? [])
    throw error
  }
}
export const untrash = (tickets: readonly OutsideTicket[]): Promise<string[]> => invoke('explorer_untrash', { tickets })
export async function deleteForGood(paths: readonly string[]): Promise<Failed[]> {
  const stayed = await invoke('explorer_delete', { paths }).then(
    () => [],
    (error: unknown) => {
      if (Array.isArray(error)) return error as Failed[]
      throw error
    },
  )
  const kept = stayed.map((one) => one.path)
  gone(leftOf(paths, kept))
  return stayed
}
export const clashesIn = (sources: readonly string[], folder: string): Promise<string[]> =>
  invoke('explorer_clashes', { sources, folder })
async function carried(how: 'copy' | 'move', asked: Promise<Transferred>): Promise<Transferred> {
  const done = await asked
  if (how === 'move') went(done.done.filter((one) => !one.stayed))
  return done
}
export const transfer = (
  job: string,
  sources: readonly string[],
  folder: string,
  how: 'copy' | 'move',
  clash: Clash,
  staying: readonly string[] = [],
  fenced = false,
): Promise<Transferred> =>
  carried(how, invoke('explorer_transfer', { job, sources, folder, how, clash, staying, fenced }))
export const put = (job: string, pairs: readonly Pair[], how: 'copy' | 'move'): Promise<Transferred> =>
  carried(how, invoke('explorer_put', { job, pairs, how }))
export const cancelJob = (job: string): Promise<void> => invoke('explorer_cancel', { job })
export interface Facts extends Entry {
  path: string
  born: number | null
  accessed: number | null
  readonly: boolean
  mode: string | null
  link: string | null
}
export const factsOf = (path: string): Promise<Facts> => invoke('explorer_facts', { path })
export interface Peek {
  bytes: Uint8Array
  cut: boolean
}
export async function peekAt(path: string, most: number): Promise<Peek> {
  const read = new Uint8Array(await invoke('explorer_peek', { path, most }))
  return { bytes: read.subarray(0, Math.max(0, read.length - 1)), cut: read.at(-1) === 1 }
}
export interface Count {
  files: number
  folders: number
  bytes: number
  cancelled: boolean
}
export const countIn = (job: string, path: string): Promise<Count> => invoke('explorer_count', { job, path })
export interface Found extends Entry {
  within: string
}
export interface Searched {
  found: number
  cut: boolean
  cancelled: boolean
}
export const searchBelow = (job: string, folder: string, query: string, hidden: boolean): Promise<Searched> =>
  invoke('explorer_search', { job, folder, query, hidden })
