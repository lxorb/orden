import { isRecord, samePath, stored } from '../../platform/src/api'
import type { Space } from './workspace.svelte'

export const SPACES_KEY = 'orden:spaces'
export const GONE_KEY = 'orden:spaces-gone'
export function spacesFrom(saved: unknown): Space[] {
  if (!Array.isArray(saved)) return []
  const out: Space[] = []
  for (const one of saved) {
    if (!isRecord(one)) continue
    const { id, name, root } = one
    if (typeof id !== 'string' || typeof name !== 'string' || typeof root !== 'string') continue
    if (out.some((held) => held.id === id || samePath(held.root, root))) continue
    out.push({ id, name, root })
  }
  return out
}
export const listedSpaceAt = (root: string): string | null =>
  [SPACES_KEY, GONE_KEY].flatMap((key) => spacesFrom(stored(key))).find((one) => samePath(one.root, root))?.id ?? null
