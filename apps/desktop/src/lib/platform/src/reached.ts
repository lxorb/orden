import { EVERYWHERE, type Reach } from '@orden/contracts'
import { samePath } from './space-paths'
import { invoke, isNative } from './tauri'

interface Held {
  root: string | null
  written: string | null
  path: string
}
const heldAt = (path: string) => invoke<Held | null>('held_at', { path }).catch(() => null)
const inItsSpace = (held: Held | null): held is Held =>
  typeof held?.path === 'string' && samePath(held.written ?? null, held.root ?? null)
declare const made: unique symbol
export type Reached = string & { readonly [made]: true }
export const forReader = (path: string) => path as Reached
export async function reachedAt(reach: Reach, path: string): Promise<Reached | null> {
  if (reach === EVERYWHERE) return forReader(path)
  if (!reach(path)) return null
  const held = await heldAt(path)
  return inItsSpace(held) && reach(held.path) ? (held.path as Reached) : null
}
export async function isOwnFile(path: string): Promise<boolean | null> {
  if (!isNative) return true
  const held = await heldAt(path)
  return held && (held.root === null ? inItsSpace(held) : samePath(held.path, path))
}
export async function staysInItsSpace(path: string): Promise<boolean> {
  return !isNative || inItsSpace(await heldAt(path))
}
