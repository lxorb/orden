import { heldDatabase } from './held-database'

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
async function within<T>(mode: IDBTransactionMode, run: (rows: IDBObjectStore) => T): Promise<T> {
  const tx = await database.transaction(STORE, mode)
  return new Promise((resolve, reject) => {
    const ran = run(tx.objectStore(STORE))
    tx.oncomplete = () => resolve(ran)
    tx.onabort = () => reject(tx.error ?? new Error('what is owed could not be kept'))
  })
}
export interface Owing {
  readonly by: readonly [kind: string, who: string, key: string]
  readonly next: (was: unknown) => unknown
}
export async function oweTogether(owing: readonly Owing[]): Promise<void> {
  await within('readwrite', (rows) => {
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
  })
}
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
      const found = await within('readonly', (rows) => rows.index(BY).getAll(range) as IDBRequest<OwedRow<T>[]>)
      return found.result.sort((a, b) => a.at - b.at)
    },
    paid: async (paid: readonly OwedRow<T>[]): Promise<void> => {
      await within('readwrite', (rows) => {
        for (const { at } of paid) rows.delete(at)
      })
    },
  }
}
