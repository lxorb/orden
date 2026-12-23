import type { Source } from './source'
import type { Session } from './sessions.svelte'

export interface Run {
  readonly id: string
  readonly source: Source | null
  readonly host: string | null
}
export type Shell =
  | { is: 'idle'; run: null }
  | { is: 'starting' | 'running'; run: Run; joining: boolean }
  | { is: 'exited'; run: Run | null; code: number }
  | { is: 'away'; run: Run | null }
  | { is: 'closed'; run: null }
export interface Allowed {
  readonly by: 'person'
}
const allowed = new Set<string>()
export const allow = (tabId: string): void => void allowed.add(tabId)
export const allowance = (tabId: string): Allowed | null => (allowed.delete(tabId) ? { by: 'person' } : null)
export const sessions = new Map<string, Session>()
export const ptyOf = (tabId: string): string | undefined => sessions.get(tabId)?.runningPty
export const shellRunning = (tabId: string): boolean => sessions.get(tabId)?.current ?? false
export const sessionEnded = (tabId: string): boolean => sessions.get(tabId)?.finished ?? false
