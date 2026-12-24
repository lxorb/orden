import type { ScannedNote } from '@orden/scan/note'
import { heldDatabase, whole } from '../../../held-database/src/api'
import { allBelow } from './slices'

export interface KeptScan {
  path: string
  turn: string
  note: ScannedNote
}
type Row = KeptScan & { by: string }
const NOTES = 'notes'
const held = heldDatabase('orden-scans', 1, (request) => request.result.createObjectStore(NOTES, { keyPath: 'path' }))
async function over(work: (store: IDBObjectStore) => void): Promise<void> {
  const change = await held.transaction(NOTES, 'readwrite')
  await whole(change, () => work(change.objectStore(NOTES)))
}
async function asked<T>(ask: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const transaction = await held.transaction(NOTES)
  const request = ask(transaction.objectStore(NOTES))
  await whole(transaction, () => undefined)
  return request.result
}
export const scans = {
  async below(root: string): Promise<KeptScan[]> {
    const rows = await allBelow(root, (range, most) => asked((store) => store.getAll(range, most) as IDBRequest<Row[]>))
    return rows.filter((row) => row.by === __ORDEN_BUILD__)
  },
  keep: (found: readonly KeptScan[]): Promise<void> =>
    over((store) => {
      for (const one of found) store.put({ ...one, by: __ORDEN_BUILD__ } satisfies Row)
    }),
  async forget(paths: readonly string[]): Promise<void> {
    if (!paths.length) return
    await over((store) => {
      for (const path of paths) store.delete(path)
    })
  },
  async only(there: ReadonlySet<string>): Promise<void> {
    const held = (await asked((store) => store.getAllKeys())) as string[]
    await scans.forget(held.filter((path) => !there.has(path)))
  },
}
