import { EVERYWHERE, type Reach } from '@orden/contracts'
import { holds } from '../../automation/src/api'
import { fileBytes, foldedPath, invoke, reachedAt, spaceHolding } from '../../platform/src/api'
import { protection } from '../../protect/src/api'
import { workspace } from '../../workspace/src/api'
import { type Reaching, reachesSpace } from './places'
import { Refused } from './refused'

function refused(shown: string): Refused {
  return new Refused(
    'protected',
    `${shown} is protected: the reader has to unlock it and choose Let agents read in its menu`,
  )
}
export function unlocked(path: string, shown: string): void {
  if (!protection.agentsMay(path)) throw refused(shown)
}
export function unlockedAll(path: string, shown: string): void {
  if (!protection.agentsMayAll(path)) throw refused(shown)
}
export const seen = (path: string): boolean => protection.agentsMay(path)
export function pathInReach(call: Reaching, path: string): boolean {
  const home = spaceHolding(workspace.spaces, path)
  if (home) return reachesSpace(call, home.id)
  return holds(call.caller, 'files')
}
export const agentReach =
  (call: Reaching): Reach =>
  (path) =>
    foldedPath(path) === path && pathInReach(call, path) && seen(path)
declare const made: unique symbol
export type Reached = string & { readonly [made]: true }
export async function readable(call: Reaching, path: string, shown: string): Promise<Reached> {
  unlocked(path, shown)
  const real = await reachedAt(call.caller.agent === null ? EVERYWHERE : agentReach(call), path)
  if (real === null) throw new Refused('not_found', `there is no ${shown}`)
  return real as Reached
}
export const wordsAt = (path: Reached): Promise<string | null> =>
  invoke<string>('read_note', { path }).catch(() => null)
export const bytesAt = (path: Reached): Promise<Uint8Array> => fileBytes(path)
export async function noteWords(call: Reaching, path: string, shown: string): Promise<string | null> {
  return wordsAt(await readable(call, path, shown))
}
