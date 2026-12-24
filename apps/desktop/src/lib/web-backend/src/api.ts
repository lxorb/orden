import type { HoldsSpaces } from './internal/convert'
import type * as Export from './internal/export'
import type * as Search from './internal/search'
import type * as Spaces from './internal/spaces'
import type * as Watch from './internal/watch'
import type * as Client from './web/search-client'
import type { meta } from './web/store'

type Space = Parameters<typeof Spaces.listedWith>[0][number]
const absent = (): Promise<never> => Promise.reject(new Error('this phone build carries no web backend'))
const NOTHING_KEPT: typeof Watch = {
  mountedFor: () => Promise.resolve(false),
  hearInternal: () => null,
  listInternal: () => Promise.resolve(null),
  listedUnder: () => Promise.resolve(null),
}
const commands = () => (__WEB_BACKEND__ ? import('./web/commands') : absent())
const carry = () => (__WEB_BACKEND__ ? import('./web/carry-database') : absent())
const client = () => (__WEB_BACKEND__ ? import('./web/search-client') : absent())
const search = () => (__WEB_BACKEND__ ? import('./internal/search') : absent())
const spaces = () => (__WEB_BACKEND__ ? import('./internal/spaces') : null)
const work = () => (__WEB_BACKEND__ ? import('./internal/work') : null)
export const webInvoke = async <T>(command: string, args?: Record<string, unknown>): Promise<T> =>
  (await commands()).webInvoke<T>(command, args)
export const seed = async (first?: () => void) => (await commands()).seed(first)
export const webMeta = async (): Promise<Pick<typeof meta, 'get' | 'change'>> =>
  __WEB_BACKEND__ ? (await import('./web/store')).meta : absent()
export const carriedName = async (to: string) => (await carry()).carriedName(to)
export const carryScratchpad = async () => (await commands()).carryScratchpad()
export const carrySyncStores = async () => (await carry()).carrySyncStores()
export const formerDatabase = async (to: string) => (await carry()).formerDatabase(to)
export const searchInWorker = async (...asked: Parameters<typeof Client.searchInWorker>) =>
  (await client()).searchInWorker(...asked)
export const warmSpace = async (...asked: Parameters<typeof Client.warmSpace>) => {
  ;(await client()).warmSpace(...asked)
}
export const searchInternal = async (...asked: Parameters<typeof Search.searchInternal>) =>
  (await search()).searchInternal(...asked)
export const warmInternal = async (root: string) => (await search()).warmInternal(root)
export const internalInvoke = async <T>(command: string, args?: Record<string, unknown>): Promise<T> =>
  __WEB_BACKEND__ ? (await import('./internal/route')).internalInvoke<T>(command, args) : absent()
export const keptMounts = (): Promise<typeof Watch> =>
  __WEB_BACKEND__ ? import('./internal/watch') : Promise.resolve(NOTHING_KEPT)
export const listedWith = async (folders: readonly Space[]) => (await spaces())?.listedWith(folders) ?? [...folders]
export const keptCameFrom = async () => (await spaces())?.keptCameFrom() ?? []
export const keptFolder = async (root: string) => (await spaces())?.keptFolder(root) ?? null
export const convertAll = async (ws: HoldsSpaces): Promise<void> =>
  __WEB_BACKEND__ ? (await import('./internal/convert')).convertAll(ws) : absent()
export const keepWorking = async (): Promise<void> => (await (work() ?? absent())).keepWorking()
export const diskPathOf = async (path: string) => (await work())?.diskPathOf(path) ?? path
export const workingPath = async (path: string) => (await work())?.workingPath(path) ?? null
export const workingFolder = async (path: string) => (await work())?.workingFolder(path) ?? null
export const exportSpace = async (...asked: Parameters<typeof Export.exportSpace>) =>
  __WEB_BACKEND__ ? (await import('./internal/export')).exportSpace(...asked) : absent()
