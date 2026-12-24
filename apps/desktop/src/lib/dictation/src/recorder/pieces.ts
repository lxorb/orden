import { account } from '../../../accounts/src/api'
import { ANSWERS_WITHIN, asked, heldDatabase } from '../../../held-database/src/api'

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
const opened = (answersWithin?: number) =>
  heldDatabase(
    'orden-recordings',
    1,
    (request) => request.result.createObjectStore(PIECES, { keyPath: ['id', 'at'] }),
    answersWithin,
  )
const held = opened()
const hurried = opened(ANSWERS_WITHIN)
const every = (id: string) => IDBKeyRange.bound([id], [id, []])
export const whoRecords = (): string | null | undefined =>
  account.known?.id ?? account.guest?.id ?? (account.unreached ? undefined : null)
export const pieces = {
  put: (rows: readonly Piece[]): Promise<void> =>
    hurried.within(PIECES, 'readwrite', (store) => {
      for (const row of rows) store.put(row)
    }),
  of: (id: string): Promise<Piece[]> => held.within<Piece[]>(PIECES, 'readonly', (store) => store.getAll(every(id))),
  last: (id: string): Promise<Piece | undefined> =>
    held.within<Piece | undefined>(PIECES, 'readonly', function* (store) {
      return (yield* asked(store.openCursor(every(id), 'prev')))?.value as Piece | undefined
    }),
  drop: (id: string): Promise<void> => hurried.within(PIECES, 'readwrite', (store) => store.delete(every(id))),
  recordings: async (...whose: (string | null)[]): Promise<string[]> => {
    const keys = await held.within(PIECES, 'readonly', (store) => store.getAllKeys())
    const theirs: string[] = []
    for (const id of new Set(keys.map((key) => (key as [string, number])[0]))) {
      const last = await pieces.last(id)
      if (last && whose.includes(last.account)) theirs.push(id)
    }
    return theirs
  },
}
