import { settingsWindow } from '@orden/contracts'
import type { Reached } from '../../platform/src/api'
import type { Version } from './versions'

export { recovery, STORAGE_KEY as RECOVERY_KEY } from './recovery.svelte'
export type { Version } from './versions'
export type UpdateKind =
  | 'created'
  | 'edited'
  | 'renamed'
  | 'locked'
  | 'unlocked'
  | 'archived'
  | 'unarchived'
  | 'shared'
  | 'unshared'
  | 'published'
  | 'unpublished'
  | 'restored'
export interface Update {
  at: number
  kind: UpdateKind
  who: string
  avatar: string | null
  person: string | null
  changes: number
  from?: string | undefined
  to?: string | undefined
  role?: 'read' | 'write' | undefined
}
export const loadHistory = () => import('./History.svelte')
export const versionsOf = async (path: string): Promise<Version[]> => (await import('./versions')).versionsOf(path)
export const versionText = async (version: Version, notePath: Reached): Promise<string> =>
  (await import('./versions')).versionText(version, notePath)
export const updatesOf = async (path: string): Promise<Update[]> => (await import('./updates')).updatesOf(path)
export function importantOf(all: readonly Update[]): Update[] {
  const out: Update[] = []
  for (const update of all) {
    const last = out.at(-1)
    if (last?.kind === 'edited' && update.kind === 'edited' && last.who === update.who) {
      out[out.length - 1] = { ...last, changes: last.changes + update.changes }
      continue
    }
    out.push(update)
  }
  return out
}
let asked: number | null = null
let hearer: ((at: number | null) => void) | null = null
export function showUpdates(at?: number): void {
  asked = at ?? null
  if (settingsWindow().historyOpen && hearer) hearer(takeAsked())
  else settingsWindow().historyOpen = true
}
export function takeAsked(): number | null {
  const at = asked
  asked = null
  return at
}
export function hearAsked(hear: (at: number | null) => void): () => void {
  hearer = hear
  return () => {
    if (hearer === hear) hearer = null
  }
}
