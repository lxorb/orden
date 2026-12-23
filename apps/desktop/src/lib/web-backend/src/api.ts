import type { DialogAnswer } from '@orden/contracts'
import type { Found } from '@orden/scan/search/walk'
import type { FuzzyHit } from '@orden/scan/search/fuzzy'
import type { Hit } from '@orden/scan/search/match'
import type { Ended, Query } from '@orden/scan/search/query'
import type { Warmth } from '@orden/scan/search/warmth'
import type { ItemMeta } from '@orden/sync-core'
import type { Twins } from './internal/convert'
import type * as Watch from './internal/watch'

interface Space {
  name: string
  path: string
}
interface KeptFolder {
  name: string
  readText(path: string): Promise<string | null>
  read(path: string): Promise<Uint8Array | null>
}
interface WebMeta {
  get(key: string): Promise<string | undefined>
  put(key: string, value: string): Promise<unknown>
  remove(key: string): Promise<unknown>
  change(key: string, change: (was: string | undefined) => string): Promise<void>
}
const absent = (): Promise<never> => Promise.reject(new Error('this phone build carries no web backend'))
const NOTHING_KEPT: typeof Watch = {
  mountedFor: () => Promise.resolve(false),
  hearInternal: () => null,
  listInternal: () => Promise.resolve(null),
  listedUnder: () => Promise.resolve(null),
}
export const webInvoke = async <T>(command: string, args?: Record<string, unknown>): Promise<T> =>
  __WEB_BACKEND__ ? (await import('./web/commands')).webInvoke<T>(command, args) : absent()
export const seed = async (): Promise<boolean> => (__WEB_BACKEND__ ? (await import('./web/commands')).seed() : absent())
export const webMeta = async (): Promise<WebMeta> => (__WEB_BACKEND__ ? (await import('./web/store')).meta : absent())
export const carriedName = async (to: string): Promise<string> =>
  __WEB_BACKEND__ ? (await import('./web/carry-database')).carriedName(to) : absent()
export const formerDatabase = async (to: string): Promise<string> =>
  __WEB_BACKEND__ ? (await import('./web/carry-database')).formerDatabase(to) : absent()
export const searchInWorker = async (
  root: string,
  query: Query,
  terms: string[],
  limit: number,
  onFound: (found: Found) => void,
  excluded: readonly string[] = [],
): Promise<Ended> => {
  if (!__WEB_BACKEND__) return absent()
  return (await import('./web/search-client')).searchInWorker(root, query, terms, limit, onFound, excluded)
}
export const warmSpace = async (root: string, heard: (warmth: Warmth) => void): Promise<void> => {
  if (!__WEB_BACKEND__) return absent()
  ;(await import('./web/search-client')).warmSpace(root, heard)
}
export const internalInvoke = async <T>(command: string, args?: Record<string, unknown>): Promise<T> =>
  __WEB_BACKEND__ ? (await import('./internal/route')).internalInvoke<T>(command, args) : absent()
export const keptMounts = (): Promise<typeof Watch> =>
  __WEB_BACKEND__ ? import('./internal/watch') : Promise.resolve(NOTHING_KEPT)
export const listedWith = async (folders: readonly Space[]): Promise<Space[]> =>
  __WEB_BACKEND__ ? (await import('./internal/spaces')).listedWith(folders) : [...folders]
export const keptCameFrom = async (): Promise<{ root: string; from: string }[]> =>
  __WEB_BACKEND__ ? (await import('./internal/spaces')).keptCameFrom() : []
export const keptFolder = async (root: string): Promise<KeptFolder | null> =>
  __WEB_BACKEND__ ? (await import('./internal/spaces')).keptFolder(root) : null
export const convertAll = async (ws: Twins): Promise<void> => {
  if (!__WEB_BACKEND__) return absent()
  await (await import('./internal/convert')).convertAll(ws)
}
export const keepWorking = async (): Promise<void> => {
  if (!__WEB_BACKEND__) return absent()
  await (await import('./internal/work')).keepWorking()
}
export const diskPathOf = async (path: string): Promise<string> =>
  __WEB_BACKEND__ ? (await import('./internal/work')).diskPathOf(path) : path
export const workingPath = async (path: string): Promise<string | null> =>
  __WEB_BACKEND__ ? (await import('./internal/work')).workingPath(path) : null
export const workingFolder = async (path: string): Promise<string | null> =>
  __WEB_BACKEND__ ? (await import('./internal/work')).workingFolder(path) : null
export const searchInternal = async (
  root: string,
  query: Query,
  terms: readonly string[],
  limit: number,
  onFound: (found: { hits: Hit[]; loose: FuzzyHit[] }) => void,
  excluded: readonly string[],
): Promise<Ended | null> =>
  __WEB_BACKEND__
    ? (await import('./internal/search')).searchInternal(root, query, terms, limit, onFound, excluded)
    : absent()
export const warmInternal = async (root: string): Promise<Warmth | null> =>
  __WEB_BACKEND__ ? (await import('./internal/search')).warmInternal(root) : absent()
export const exportSpace = async (
  root: string,
  name: string,
  metaOf: (path: string) => ItemMeta | null,
  leftOut: (path: string) => boolean,
  answer: DialogAnswer | undefined,
): Promise<string | null> =>
  __WEB_BACKEND__ ? (await import('./internal/export')).exportSpace(root, name, metaOf, leftOut, answer) : absent()
