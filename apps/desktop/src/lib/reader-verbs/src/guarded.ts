import { absurd, EVERYWHERE, type Reach } from '@orden/contracts'
import { holds } from '../../automation/src/api'
import {
  fileBytes,
  foldedPath,
  invoke,
  lookThrough,
  type Reached,
  reachedAt,
  spaceHolding,
} from '../../platform/src/api'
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
export const liesInReach = async (call: Reaching, path: string): Promise<boolean> =>
  call.caller.agent === null || (await reachedAt((one) => pathInReach(call, one), path)) !== null
export const agentReach =
  (call: Reaching): Reach =>
  (path) =>
    foldedPath(path) === path && pathInReach(call, path) && seen(path)
export async function readable(call: Reaching, path: string, shown: string): Promise<Reached> {
  unlocked(path, shown)
  const real = await reachedAt(call.caller.agent === null ? EVERYWHERE : agentReach(call), path)
  if (real === null) throw new Refused('not_found', `there is no ${shown}`)
  return real
}
export async function wordsAt(path: Reached, shown: string): Promise<string | null> {
  const read = await lookThrough(invoke, path)
  switch (read.kind) {
    case 'text':
      return read.text
    case 'gone':
      return null
    case 'unread':
      throw new Refused('failed', `${shown} could not be read`)
    default:
      return absurd(read)
  }
}
export const bytesAt = (path: Reached): Promise<Uint8Array> => fileBytes(path)
export async function noteWords(call: Reaching, path: string, shown: string): Promise<string | null> {
  return wordsAt(await readable(call, path, shown), shown)
}
