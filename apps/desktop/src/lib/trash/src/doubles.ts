import { sync } from '../../sync-store/src/api'
import { invoke, joinPath } from '../../platform/src/api'
import type { TrashItem } from './trash.svelte'
import { workspace } from '../../workspace/src/api'

export interface AccountNote {
  spaceId: string
  path: string
  deletedAt: number
}
export function rootOfSpace(spaceId: string): string | null {
  const space = workspace.spaces.find((one) => sync.remoteIdFor(one.root) === spaceId)
  return space?.root ?? null
}
export function doublesOf(
  device: readonly TrashItem[],
  account: readonly AccountNote[],
  rootOf: (spaceId: string) => string | null,
): string[] {
  const gone = new Map<string, number>()
  for (const note of account) {
    const root = rootOf(note.spaceId)
    if (root === null) continue
    const key = joinPath(root, note.path).replace(/\\/g, '/').toLowerCase()
    gone.set(key, Math.min(gone.get(key) ?? Infinity, note.deletedAt))
  }
  return device
    .filter((item) => {
      if (item.kind !== 'note' || !item.arrived) return false
      const at = item.from === undefined ? undefined : gone.get(item.from.toLowerCase())
      return at !== undefined && item.deletedAt >= at
    })
    .map((item) => item.id)
}
export async function withoutDoubles(device: TrashItem[], account: readonly AccountNote[]): Promise<TrashItem[]> {
  const doubles = new Set(doublesOf(device, account, rootOfSpace))
  if (!doubles.size) return device
  const ids = device.filter((item) => doubles.has(item.id)).map((item) => item.ref)
  await invoke('purge_trash', { ids }).catch(() => undefined)
  return device.filter((item) => !doubles.has(item.id))
}
