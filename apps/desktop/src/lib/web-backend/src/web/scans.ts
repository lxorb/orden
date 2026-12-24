import type { ScannedNote } from '@orden/scan/note'
import { ANSWERS_WITHIN, asked, heldDatabase } from '../../../held-database/src/api'
import { allBelow } from './slices'

export interface KeptScan {
  path: string
  turn: string
  note: ScannedNote
}
type Row = KeptScan & { by: string }
const NOTES = 'notes'
const held = heldDatabase(
  'orden-scans',
  1,
  (request) => request.result.createObjectStore(NOTES, { keyPath: 'path' }),
  ANSWERS_WITHIN,
)
export const scans = {
  async below(root: string): Promise<KeptScan[]> {
    const rows = await allBelow(root, (range, most) =>
      held.within<Row[]>(NOTES, 'readonly', (store) => store.getAll(range, most)),
    )
    return rows.filter((row) => row.by === __ORDEN_BUILD__)
  },
  keep: (found: readonly KeptScan[]): Promise<void> =>
    held.within(NOTES, 'readwrite', (store) => {
      for (const one of found) store.put({ ...one, by: __ORDEN_BUILD__ } satisfies Row)
    }),
  async forget(paths: readonly string[]): Promise<void> {
    if (!paths.length) return
    await held.within(NOTES, 'readwrite', (store) => {
      for (const path of paths) store.delete(path)
    })
  },
  only: (there: ReadonlySet<string>): Promise<void> =>
    held.within(NOTES, 'readwrite', function* (store) {
      for (const path of (yield* asked(store.getAllKeys())) as string[]) if (!there.has(path)) store.delete(path)
    }),
}
