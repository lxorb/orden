import { log } from './log'
import { invokeArriving } from './writes'

export const fileThere = (path: string): Promise<boolean> =>
  invokeArriving<boolean>('file_there', { path }).catch(() => true)
export type RootId = string
export class RootLeft extends Error {}
export const rootIdentity = (root: string): Promise<RootId | null> =>
  invokeArriving<unknown>('root_identity', { path: root }).then(
    (id) => (typeof id === 'string' ? id : null),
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
  return known && known === now ? ({} as Absent) : null
}
export function judgeMissing(
  root: string,
  known: RootId | null | undefined,
  now: RootId | null,
  tracked: number,
  found: number,
): Absent | 'adopts' | 'waits' {
  const absent = absentFrom(known, now)
  if (absent) return absent
  if (now === null) {
    sayOnce(awayLine(root))
    return 'waits'
  }
  if (!now) sayOnce(`${root} cannot be told from another folder, so no file missing from it is taken as deleted`)
  if (known === now || ((now || !known) && (!tracked || found))) return 'adopts'
  sayOnce(awayLine(root))
  return 'waits'
}
