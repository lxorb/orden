import { providePort, type SyncStorePort } from '@orden/contracts'

export const QUIET: SyncStorePort = {
  engineReady: true,
  passing: false,
  pass: () => Promise.resolve(),
  nudge: () => undefined,
  remoteIdFor: () => null,
  spaceIdKept: () => null,
  roleKept: () => null,
  pathOf: () => null,
  idOf: () => null,
  moved: () => undefined,
  decided: () => undefined,
  entryIdAt: () => null,
  entryPathOf: () => null,
}
export function serveSyncStore(given: Partial<SyncStorePort> = {}): () => void {
  const spaceIdKept = (root: string) => given.remoteIdFor?.(root) ?? null
  return providePort('sync.store', { ...QUIET, spaceIdKept, ...given })
}
