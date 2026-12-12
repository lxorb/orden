import { EVERYWHERE, type Reach } from '@orden/contracts'
import { samePath } from './space-paths'
import { invoke } from './tauri'

interface Held {
  root: string | null
  written: string | null
  path: string
}
export async function reachedAt(reach: Reach, path: string): Promise<string | null> {
  if (reach === EVERYWHERE) return path
  if (!reach(path)) return null
  const held = await invoke<Held | null>('held_at', { path }).catch(() => null)
  if (typeof held?.path !== 'string') return null
  return samePath(held.written ?? null, held.root ?? null) && reach(held.path) ? held.path : null
}
