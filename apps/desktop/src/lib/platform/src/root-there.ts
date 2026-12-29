import type { Entry } from '@orden/contracts'
import { log } from './log'
import { mustRead } from './on-disk'
import { isPictureCopy, nameOf } from './space-paths'
import { isNative } from './tauri'
import { invokeArriving } from './writes'

export const fileThere = (path: string): Promise<boolean> => invokeArriving('file_there', { path }).catch(() => true)
export type RootId = string
export const UNTOLD_ROOT: RootId = '?'
export const CHOSEN_ROOT: RootId = '!'
export const rootIdOf = (said: string): RootId => said || UNTOLD_ROOT
export class RootLeft extends Error {}
export const rootIdentity = (root: string): Promise<RootId | null> =>
  invokeArriving('root_identity', { path: root }).then(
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
interface Count {
  readonly lost: number
  readonly of: number
}
declare const whole: unique symbol
export interface Missed extends Count {
  readonly [whole]: true
}
export const missedBy = (lost: number, of: number, unknown: readonly string[]): Missed | null =>
  unknown.length ? null : ({ lost, of } as Missed)
export const ONE = { lost: 1, of: 1 } as Missed
const MANY = 10
export const tooMany = ({ lost, of }: Count): boolean => lost > 1 && lost >= Math.min(MANY, of)
const stillThere = (known: RootId | null | undefined, now: RootId | null, missed: Count): boolean =>
  !!known && known === now && now !== UNTOLD_ROOT && !tooMany(missed)
export const absentFrom = (
  known: RootId | null | undefined,
  now: RootId | null,
  missed: Missed | null,
): Absent | null => (missed && stillThere(known, now, missed) ? ({} as Absent) : null)
export interface InFolder {
  readonly name: string
  readonly size: number
  readonly mtime: number
  readonly hidden: boolean
}
export type Unshown = InFolder & { readonly path: string }
export async function unshownBeside(
  folder: string,
  list: (folder: string) => Promise<readonly InFolder[] | null>,
): Promise<Unshown[] | null> {
  const out: Unshown[] = []
  for (const at of [folder, folder ? `${folder}/assets` : 'assets']) {
    const files = await list(at)
    if (!files) return null
    out.push(...files.map((one) => ({ ...one, path: at ? `${at}/${one.name}` : one.name })))
  }
  return out.filter((one) => one.hidden || isPictureCopy(one.path))
}
export interface SeenRoot {
  readonly rootId?: RootId | null
  readonly left?: RootId | undefined
}
export interface RootMark extends SeenRoot {
  readonly [judged]: true
  readonly rootId: RootId
  readonly absent: boolean
  readonly replaced: boolean
}
export type Proof = 'unasked' | 'bare' | 'known' | 'unread' | 'none'
export type Unrooted = 'unread' | 'away' | 'stranger'
export function judgeRoot(
  { rootId: known, left }: SeenRoot,
  now: RootId | null,
  tracked: number,
  found: number,
  holding: boolean,
  proof: Proof = 'unasked',
): RootMark | Unrooted {
  if (now === null) return 'unread'
  const same = known === now
  const back = now === left
  if (!same && !back && known !== CHOSEN_ROOT) {
    const seen = !tracked || found > 0
    if (known && (!seen || now === UNTOLD_ROOT)) return 'away'
    if (!known && !seen && proof === 'unread') return 'unread'
    if (!known && !seen && proof !== 'bare' && proof !== 'known') return 'stranger'
  }
  const replaced = !!known && !same
  const leaves = same ? left : replaced && !holding && !back ? known : undefined
  const absent = stillThere(known, now, { lost: tracked - found, of: tracked })
  return { rootId: now, left: leaves, absent, replaced } as RootMark
}
export const isRoot = (said: RootMark | Unrooted): said is RootMark => typeof said === 'object'
export function sayRoot<T extends RootMark | Unrooted>(root: string, said: T): T {
  if (!isRoot(said)) sayOnce(awayLine(root))
  else if (said.rootId === UNTOLD_ROOT)
    sayOnce(`${root} cannot be told from another folder, so no file missing from it is taken as deleted`)
  return said
}
export async function rootBy(
  judge: (proof?: Proof) => RootMark | Unrooted,
  prove: () => Promise<Proof>,
): Promise<RootMark | Unrooted> {
  const said = judge()
  return said === 'stranger' ? judge(await prove()) : said
}
const PLAIN: RootId = '-'
export const judgeDrive = (
  folder: string,
  known: RootId | null | undefined,
  now: RootId | undefined,
  tracked: number,
  found: number,
): RootMark | null => {
  const said = sayRoot(folder, judgeRoot({ rootId: known ?? null }, now ?? PLAIN, tracked, found, false))
  return isRoot(said) ? said : null
}
export async function kindOnDisk(path: string): Promise<'file' | 'folder'> {
  if (await mustRead('file_stamp', { path })) return 'file'
  if (await invokeArriving('root_there', { path })) return 'folder'
  if (!(await fileThere(path))) throw new Error('nothing is there')
  if (isNative) throw new Error('could not be read')
  return 'file'
}
export const entryOnDisk = async (path: string): Promise<Entry> =>
  (await kindOnDisk(path)) === 'folder'
    ? invokeArriving('read_tree', { root: path, options: { showHidden: true } })
    : { name: nameOf(path), path, is_dir: false, modified: 0, created: 0, children: [] }
