import type { HeldDatabase } from './held-database'

const VERSION = 'version'
export function newVersion(meta: IDBObjectStore, onlyFrees = false): void {
  if (onlyFrees) meta.delete(VERSION)
  else meta.put(crypto.randomUUID(), VERSION)
}
export const versionOf = (held: HeldDatabase): Promise<unknown> =>
  held.within<unknown>('meta', 'readonly', (meta) => meta.get(VERSION))
