import { expect, test, vi } from 'vitest'
import { serveSyncStore } from '../../../../test/sync-store'
import { syncedCopies } from './synced'

test('the copies other apps left are counted and taken off by the engine, which knows its tree', async () => {
  const nudge = vi.fn()
  serveSyncStore({ nudge })
  const unsync = vi.fn(() => Promise.resolve(2))
  const engine = {
    held: { notes: [], answer: () => Promise.resolve(undefined) },
    store: { read: () => Promise.reject(new Error('unused')) },
    on: () => () => undefined,
    copies: { foreignCopies: () => [{ space: { id: 's1' } }, { space: { id: 's1' } }], unsync },
  }
  const copies = syncedCopies(engine)
  expect(copies.count).toBe(2)
  await copies.remove()
  expect(unsync).toHaveBeenCalledOnce()
  expect(nudge.mock.calls).toEqual([[{ space: 's1' }]])
})
