import { heldDatabase, within } from '../../../held-database/src/api'

export interface Piece {
  id: string
  at: number
  into: string
  started: number
  type: string
  bytes: ArrayBuffer
}
const PIECES = 'pieces'
const held = heldDatabase('orden-recordings', 1, (request) => {
  request.result.createObjectStore(PIECES, { keyPath: ['id', 'at'] })
})
const every = (id: string) => IDBKeyRange.bound([id], [id, []])
export const pieces = {
  put: (rows: readonly Piece[]): Promise<void> =>
    held.landed(PIECES, 'readwrite', (store) => {
      for (const row of rows) store.put(row)
      return Promise.resolve()
    }),
  of: (id: string): Promise<Piece[]> =>
    within<Piece[]>(held, PIECES, 'readonly', (tx) => tx.objectStore(PIECES).getAll(every(id))),
  drop: (id: string): Promise<void> =>
    held.landed(PIECES, 'readwrite', (store) => {
      store.delete(every(id))
      return Promise.resolve()
    }),
  recordings: async (): Promise<string[]> => {
    const keys = await within<IDBValidKey[]>(held, PIECES, 'readonly', (tx) => tx.objectStore(PIECES).getAllKeys())
    return [...new Set(keys.map((key) => (key as [string, number])[0]))]
  },
}
