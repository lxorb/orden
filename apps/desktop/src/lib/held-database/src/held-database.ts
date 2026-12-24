import { whenQuiet, quietly } from '../../platform/src/api'

interface HeldDatabase {
  transaction(
    stores: string | readonly string[],
    mode?: IDBTransactionMode,
    options?: IDBTransactionOptions,
  ): Promise<IDBTransaction>
  landed<Result>(
    store: string,
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => Promise<Result>,
  ): Promise<Result>
  close(): void
}
const ANSWERS_WITHIN = 5_000
export async function whole<Result>(tx: IDBTransaction, work: () => Result | Promise<Result>): Promise<Result> {
  const over = new Promise<void>((landed, failed) => {
    tx.oncomplete = () => landed()
    tx.onabort = () => failed(tx.error ?? new Error(`${tx.db.name} took the change back`))
  })
  const worked = (async () => work())()
  worked
    .catch((error: unknown) => {
      quietly(error)
      tx.abort()
    })
    .catch(quietly)
  const [result] = await Promise.all([worked, over])
  return result
}
type Upgrade = (request: IDBOpenDBRequest, oldVersion: number) => void
export function heldDatabase(name: string, version: number, upgrade: Upgrade): HeldDatabase {
  let open: Promise<IDBDatabase> | null = null
  const lost = (was: Promise<IDBDatabase>) => {
    if (open === was) open = null
  }
  const database = (): Promise<IDBDatabase> => {
    if (open) return open
    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, version)
      request.onupgradeneeded = (event) => upgrade(request, event.oldVersion)
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => {
          db.close()
          lost(opening)
        }
        db.onclose = () => lost(opening)
        resolve(db)
      }
      request.onerror = () => reject(request.error ?? new Error(`${name} did not open`))
    })
    open = opening
    opening.catch((error: unknown) => {
      quietly(error)
      lost(opening)
    })
    return opening
  }
  const held: HeldDatabase = {
    async transaction(stores, mode = 'readonly', options = {}) {
      const names = typeof stores === 'string' ? stores : [...stores]
      const opening = database()
      const db = await opening
      try {
        return db.transaction(names, mode, options)
      } catch (error) {
        if (!(error instanceof DOMException) || error.name !== 'InvalidStateError') throw error
        lost(opening)
        return (await database()).transaction(names, mode, options)
      }
    },
    landed(store, mode, work) {
      return new Promise((resolve, reject) => {
        let late = false
        const patience = whenQuiet(() => {
          late = true
          held.close()
          reject(new Error(`${name} did not answer`))
        }, ANSWERS_WITHIN)
        patience()
        const run = async () => {
          const transaction = await held.transaction(store, mode, { durability: 'strict' })
          if (late) {
            transaction.abort()
            return
          }
          resolve(await whole(transaction, () => work(transaction.objectStore(store))))
        }
        run()
          .catch(reject)
          .finally(() => patience.cancel())
      })
    },
    close() {
      const was = open
      open = null
      void was?.then((db) => db.close()).catch(quietly)
    },
  }
  return held
}
