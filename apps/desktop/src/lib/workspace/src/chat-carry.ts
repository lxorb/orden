import type { Entry } from '@orden/contracts'
import { isChatTarget } from '@orden/markdown/links'
import { entryOnDisk, samePath, spaceHolding } from '../../platform/src/api'
import { services } from './services'
import { filesOf } from './space-files.svelte'
import { workspace } from './workspace.svelte'

const pointersOf = (entry: Entry): string[] => filesOf(entry).flatMap(({ path }) => (isChatTarget(path) ? [path] : []))
function pointersIn(path: string): string[] {
  const entry = workspace.entryAt(path)
  if (entry) return pointersOf(entry)
  return isChatTarget(path) ? [path] : []
}
export const pointersMoving = async (path: string): Promise<string[]> => pointersOf(await entryOnDisk(path))
export function mayCarry(path: string, root: string, pointers = pointersIn(path)): boolean {
  const from = spaceHolding(workspace.spaces, path)
  if (!from || samePath(from.root, root) || !pointers.length) return true
  return services().mayCarryBetween(from.root, root)
}
