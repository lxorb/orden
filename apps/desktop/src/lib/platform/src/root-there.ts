import { log } from './log'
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
declare const judged: unique symbol
export interface Absent {
  readonly [judged]: true
}
export function absentFrom(known: RootId | null | undefined, now: RootId | null): Absent | null {
  return known && known === now && now !== UNTOLD_ROOT ? ({} as Absent) : null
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
  return { rootId: now, left: leaves, absent: absentFrom(known, now), replaced } as RootMark
}
