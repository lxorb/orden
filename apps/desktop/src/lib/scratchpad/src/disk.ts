import type { PadDisk } from './sync'
import { heldDatabase, within } from '../../held-database/src/api'

const NAME = 'orden-pad'
const KEPT = 'kept'
export function padDisk(): PadDisk {
  const held = heldDatabase(NAME, 1, (request) => request.result.createObjectStore(KEPT))
  return {
    read: (key) => within<unknown>(held, KEPT, 'readonly', (tx) => tx.objectStore(KEPT).get(key)),
    keep: async (key, value) => {
      await within(held, KEPT, 'readwrite', (tx) => tx.objectStore(KEPT).put(value, key))
    },
  }
}
