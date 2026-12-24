import type { Entry } from '@orden/contracts'
import { log } from './log'
import { mustRead } from './on-disk'
import { folderOf, nameOf, samePath } from './space-paths'
import { isNative } from './tauri'
import { invokeArriving } from './writes'

export const fileThere = (path: string): Promise<boolean> =>
  invokeArriving<boolean>('file_there', { path }).catch(() => true)
export type RootId = string
export const UNTOLD_ROOT: RootId = '?'
export const rootIdOf = (said: string): RootId => said || UNTOLD_ROOT
export class RootLeft extends Error {}
export const rootIdentity = (root: string): Promise<RootId | null> =>
  invokeArriving<unknown>('root_identity', { path: root }).then(
    (id) => (typeof id === 'string' ? rootIdOf(id) : null),
    () => null,
  )
const said = new Set<string>()
function sayOnce(line: string) {
  if (said.has(line)) return
  said.add(line)
  log('warn', line)
}
const awayLine = (root: string) => `${root} is not the folder last seen there, so nothing in it is changed`
export async function lookedAt<T extends object>(
  ask: () => Promise<RootId | null>,
  look: (now: RootId) => Promise<T | null>,
): Promise<(T & { now: RootId }) | null> {
  const now = await ask()
  if (now === null) return null
  const seen = await look(now)
  return seen && (await ask()) === now ? { ...seen, now } : null
}
export interface Missing {
  readonly root: string
  readonly now: RootId
}
export const missingFrom = (root: string, path: string): Promise<Missing | null> =>
  lookedAt(
    () => rootIdentity(root),
    async () => ((await fileThere(path)) ? null : { root }),
  )
declare const judged: unique symbol
export interface Absent {
  readonly [judged]: true
}
export interface Missed {
  readonly lost: number
  readonly of: number
}
export const ONE: Missed = { lost: 1, of: 1 }
const MANY = 10
export const tooMany = ({ lost, of }: Missed): boolean => lost > 1 && lost >= Math.min(MANY, of)
export function absentFrom(known: RootId | null | undefined, now: RootId | null, missed: Missed): Absent | null {
  return known && known === now && now !== UNTOLD_ROOT && !tooMany(missed) ? ({} as Absent) : null
}
export interface SeenRoot {
  readonly rootId?: RootId | null
  readonly left?: RootId | undefined
}
export interface RootMark extends SeenRoot {
  readonly [judged]: true
  readonly rootId: RootId
  readonly absent: Absent | null
  readonly replaced: boolean
}
export function judgeRoot(
  root: string,
  { rootId: known, left }: SeenRoot,
  now: RootId | null,
  tracked: number,
  found: number,
  holding: boolean,
): RootMark | null {
  const same = known === now
  const back = now === left
  const untold = now === UNTOLD_ROOT
  if (untold) sayOnce(`${root} cannot be told from another folder, so no file missing from it is taken as deleted`)
  if (now === null || !(same || back || ((!untold || !known) && (!tracked || found)))) {
    sayOnce(awayLine(root))
    return null
  }
  const replaced = !!known && !same
  const leaves = same ? left : replaced && !holding && !back ? known : undefined
  const absent = absentFrom(known, now, { lost: tracked - found, of: tracked })
  return { rootId: now, left: leaves, absent, replaced } as RootMark
}
const PLAIN: RootId = '-'
export const judgeDrive = (
  folder: string,
  known: RootId | null | undefined,
  now: RootId | undefined,
  tracked: number,
  found: number,
): RootMark | null => judgeRoot(folder, { rootId: known ?? null }, now ?? PLAIN, tracked, found, false)
export async function kindOnDisk(path: string): Promise<'file' | 'folder'> {
  if (isNative) {
    if (await mustRead('file_stamp', { path })) return 'file'
    if (await invokeArriving<boolean>('root_there', { path })) return 'folder'
  } else {
    const options = { showHidden: true, papers: true, every: true }
    const beside = await invokeArriving<Entry>('read_tree', { root: folderOf(path), options })
    const here = beside.children.find((one) => samePath(one.path, path))
    if (here) return here.is_dir ? 'folder' : 'file'
  }
  throw new Error((await fileThere(path)) ? 'could not be read' : 'nothing is there')
}
export const entryOnDisk = async (path: string): Promise<Entry> =>
  (await kindOnDisk(path)) === 'folder'
    ? invokeArriving<Entry>('read_tree', { root: path, options: { showHidden: true } })
    : { name: nameOf(path), path, is_dir: false, modified: 0, created: 0, children: [] }
