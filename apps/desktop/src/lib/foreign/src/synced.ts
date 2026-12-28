import { syncStore } from '@orden/contracts'
import type { Engine } from '../../sync-client/src/api'

export interface Synced {
  count: number
  remove(): Promise<void>
}
export function syncedCopies(engine: Engine | null): Synced {
  const copies = engine?.copies
  return {
    count: copies?.foreignCopies().length ?? 0,
    remove: async () => {
      if (!copies) return
      const spaces = new Set(copies.foreignCopies().map((one) => one.space.id))
      await copies.unsync()
      for (const space of spaces) syncStore()?.nudge({ space })
    },
  }
}
