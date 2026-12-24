import type { ScannedNote } from '@orden/scan/note'
import { heldDatabase } from '../../../held-database/src/api'
import { allBelow } from './slices'

export interface KeptScan {
  path: string
  turn: string
  note: ScannedNote
}
type Row = KeptScan & { by: string }
const NOTES = 'notes'
const held = heldDatabase('orden-scans', 1, (request) => request.result.createObjectStore(NOTES, { keyPath: 'path' }))
const over = (work: (store: IDBObjectStore) => void) =>
  held.landed(NOTES, 'readwrite', (store) => {
    work(store)
    return Promise.resolve()
  })
const asked = async <T>(ask: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> =>
  (await held.landed(NOTES, 'readonly', (store) => Promise.resolve(ask(store)))).result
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
  only: (there: ReadonlySet<string>): Promise<void> =>
    over((store) => {
      const held = store.getAllKeys() as IDBRequest<string[]>
      held.onsuccess = () => {
        for (const path of held.result) if (!there.has(path)) store.delete(path)
      }
    }),
}
