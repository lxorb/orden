import { asked, heldDatabase } from './held-database'

const STORE = 'owed'
const BY = 'by'
export interface OwedRow<T> {
  at: number
  by: Owing['by']
  value: T
}
const database = heldDatabase('orden-owed', 1, (request) => {
  const rows = request.result.createObjectStore(STORE, { keyPath: 'at', autoIncrement: true })
  rows.createIndex(BY, BY, { unique: true })
})
export interface Owing {
  readonly by: readonly [kind: string, who: string, key: string]
  readonly next: (was: unknown) => unknown
}
export async function oweTogether(owing: readonly Owing[]): Promise<void> {
  if (!owing.length) return
  await database.within(STORE, 'readwrite', function* (rows) {
    for (const { by, next } of owing) {
      const was = yield* asked(rows.index(BY).get([...by]) as IDBRequest<OwedRow<unknown> | undefined>)
      const value = next(was?.value)
      if (was) rows.delete(was.at)
      if (value !== undefined) rows.add({ by, value })
    }
  })
}
async function owers(which: (kind: string) => boolean): Promise<readonly string[]> {
  return database.within(STORE, 'readonly', function* (rows) {
    const found = new Set<string>()
    const keys = rows.index(BY).openKeyCursor()
    for (let at = yield* asked(keys); at; at = yield* asked(keys)) {
      const [kind, who] = at.key as [string, string]
      if (which(kind)) found.add(who)
      at.continue([kind, who, []])
    }
    return [...found]
  })
}
async function disown(which: (kind: string) => boolean, who: string): Promise<void> {
  await database.within(STORE, 'readwrite', function* (rows) {
    const keys = rows.index(BY).openKeyCursor()
    for (let at = yield* asked(keys); at; at = yield* asked(keys)) {
      const [kind, by] = at.key as [string, string]
      if (which(kind) && by === who) rows.delete(at.primaryKey)
      at.continue()
    }
  })
}
export const keptUntilGone = (which: (kind: string) => boolean) => ({
  accounts: () => owers(which),
  forget: async (who: string, gone: boolean) => {
    if (gone) await disown(which, who)
  },
})
export function owed<T>(kind: string) {
  const owing = (who: string, key: string, next: (was: T | undefined) => T | undefined): Owing => ({
    by: [kind, who, key],
    next: (was) => next(was as T | undefined),
  })
  return {
    owing,
    owe: (who: string, key: string, value: T): Promise<void> => oweTogether([owing(who, key, () => value)]),
    of: async (who: string): Promise<OwedRow<T>[]> => {
      const range = IDBKeyRange.bound([kind, who], [kind, who, []])
      const found = await database.within<OwedRow<T>[]>(STORE, 'readonly', (rows) => rows.index(BY).getAll(range))
      return found.sort((a, b) => a.at - b.at)
    },
    paid: (paid: readonly OwedRow<T>[]): Promise<void> =>
      database.within(STORE, 'readwrite', (rows) => {
        for (const { at } of paid) rows.delete(at)
      }),
  }
}
