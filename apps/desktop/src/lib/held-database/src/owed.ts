import { heldDatabase } from './held-database'
import { within } from './within'

const STORE = 'owed'
const BY = 'by'
export interface OwedRow<T> {
  at: number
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
  await within(database, STORE, 'readwrite', (tx) => {
    const rows = tx.objectStore(STORE)
    const from = (at: number) => {
      const one = owing[at]
      if (!one) return
      const { by, next } = one
      const was = rows.index(BY).get([...by]) as IDBRequest<OwedRow<unknown> | undefined>
      was.onsuccess = () => {
        const value = next(was.result?.value)
        if (was.result) rows.delete(was.result.at)
        if (value !== undefined) rows.add({ by, value })
        from(at + 1)
      }
    }
    from(0)
    return { result: undefined }
  })
}
async function owers(which: (kind: string) => boolean): Promise<readonly string[]> {
  const found = await within(database, STORE, 'readonly', (tx) => {
    const whos = new Set<string>()
    const asked = tx.objectStore(STORE).index(BY).openKeyCursor()
    asked.onsuccess = () => {
      const { result: at } = asked
      if (!at) return
      const [kind, who] = at.key as [string, string]
      if (which(kind)) whos.add(who)
      at.continue([kind, who, []])
    }
    return { result: whos }
  })
  return [...found]
}
async function disown(which: (kind: string) => boolean, who: string): Promise<void> {
  await within(database, STORE, 'readwrite', (tx) => {
    const rows = tx.objectStore(STORE)
    const asked = rows.index(BY).openKeyCursor()
    asked.onsuccess = () => {
      const { result: at } = asked
      if (!at) return
      const [kind, by] = at.key as [string, string]
      if (which(kind) && by === who) rows.delete(at.primaryKey)
      at.continue()
    }
    return { result: undefined }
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
      const found = await within<OwedRow<T>[]>(database, STORE, 'readonly', (tx) =>
        tx.objectStore(STORE).index(BY).getAll(range),
      )
      return found.sort((a, b) => a.at - b.at)
    },
    paid: async (paid: readonly OwedRow<T>[]): Promise<void> => {
      await within(database, STORE, 'readwrite', (tx) => {
        for (const { at } of paid) tx.objectStore(STORE).delete(at)
        return { result: undefined }
      })
    },
  }
}
