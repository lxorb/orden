import { syncStore } from '@orden/contracts'
import { foreignCopy } from '@orden/sync-core'
import { account, api, fromServer, type SignIn, turnedDown } from '../../accounts/src/api'
import { stored } from '../../platform/src/api'
import { MIRRORS_KEY, type Mirror, savedRecord } from '../../sync-mirror/src/api'
import type { Engine, ForeignCopies } from '../../sync-client/src/api'

export interface Synced {
  count: number
  remove(): Promise<void>
}
export function syncedCopies(engine: Engine | null): Synced {
  if (!engine) return fromMirrors()
  if (!engine.copies) return { count: 0, remove: () => Promise.resolve() }
  return fromTree(engine.copies)
}
function fromTree(engine: ForeignCopies): Synced {
  return {
    count: engine.foreignCopies().length,
    remove: async () => {
      await engine.unsync()
      syncStore()?.nudge()
    },
  }
}
function fromMirrors(): Synced {
  const ids = savedMirrors(stored(MIRRORS_KEY), account.user?.id ?? null).flatMap((mirror) =>
    Object.entries(mirror.notes).flatMap(([path, one]) => (path.split('/').some(foreignCopy) ? [one.id] : [])),
  )
  return {
    count: ids.length,
    remove: async () => {
      const { me } = account
      if (!me) return
      let refused: Error | null = null
      for (const id of ids) refused = (await refusal(me, id)) ?? refused
      syncStore()?.nudge()
      if (refused) throw refused
    },
  }
}
async function refusal(me: SignIn, id: string): Promise<Error | null> {
  try {
    await api.deleteNote(me, id, 'person')
    return null
  } catch (error) {
    if (!fromServer(error) || !turnedDown(error)) throw error
    return error.status === 404 ? null : error
  }
}
function savedMirrors(saved: unknown, accountId: string | null): Mirror[] {
  const record = savedRecord(saved)
  if (!record || (record.whose !== null && record.whose !== accountId)) return []
  return Object.values(record.mirrors)
}
