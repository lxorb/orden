import { account } from '../../../accounts/src/api'
import { heldDatabase, within } from '../../../held-database/src/api'

export interface Piece {
  id: string
  at: number
  account: string | null
  into: string
  space: string | null
  started: number
  written: number
  type: string
  bytes: ArrayBuffer
}
const PIECES = 'pieces'
const held = heldDatabase('orden-recordings', 1, (request) => {
  request.result.createObjectStore(PIECES, { keyPath: ['id', 'at'] })
})
const every = (id: string) => IDBKeyRange.bound([id], [id, []])
export const whoRecords = (): string | null | undefined =>
  account.known?.id ?? account.guest?.id ?? (account.unreached ? undefined : null)
export const pieces = {
  put: (rows: readonly Piece[]): Promise<void> =>
    held.landed(PIECES, 'readwrite', (store) => {
      for (const row of rows) store.put(row)
      return Promise.resolve()
    }),
  of: (id: string): Promise<Piece[]> =>
    within<Piece[]>(held, PIECES, 'readonly', (tx) => tx.objectStore(PIECES).getAll(every(id))),
  last: async (id: string): Promise<Piece | undefined> => {
    const keys = await within<IDBValidKey[]>(held, PIECES, 'readonly', (tx) =>
      tx.objectStore(PIECES).getAllKeys(every(id)),
    )
    const key = keys.at(-1)
    if (key === undefined) return undefined
    return within<Piece | undefined>(held, PIECES, 'readonly', (tx) => tx.objectStore(PIECES).get(key))
  },
  drop: (id: string): Promise<void> =>
    held.landed(PIECES, 'readwrite', (store) => {
      store.delete(every(id))
      return Promise.resolve()
    }),
  recordings: async (...whose: (string | null)[]): Promise<string[]> => {
    const keys = await within<IDBValidKey[]>(held, PIECES, 'readonly', (tx) => tx.objectStore(PIECES).getAllKeys())
    const theirs: string[] = []
    for (const id of new Set(keys.map((key) => (key as [string, number])[0]))) {
      const last = await pieces.last(id)
      if (last && whose.includes(last.account)) theirs.push(id)
    }
    return theirs
  },
}
