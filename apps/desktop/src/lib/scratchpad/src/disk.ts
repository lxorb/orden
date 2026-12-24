import type { PadDisk } from './sync'
import { heldDatabase } from '../../held-database/src/api'

const NAME = 'orden-pad'
const KEPT = 'kept'
export function padDisk(): PadDisk {
  const held = heldDatabase(NAME, 1, (request) => request.result.createObjectStore(KEPT))
  return {
    read: (key) => held.within<unknown>(KEPT, 'readonly', (kept) => kept.get(key)),
    keep: (changes) =>
      held.within(KEPT, 'readwrite', (kept) => {
        for (const [key, value] of Object.entries(changes)) kept.put(value, key)
      }),
  }
}
