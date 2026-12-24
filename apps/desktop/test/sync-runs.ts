import { vi } from 'vitest'
import { account } from '../src/lib/accounts/src/api'
import { startup } from '../src/lib/launch/src/api'
import { runner } from '../src/lib/sync-client/src/api'
import { sync } from '../src/lib/sync-store/src/api'

export async function syncRuns(): Promise<typeof runner> {
  vi.spyOn(runner, 'start').mockResolvedValue()
  account.token ??= 'session'
  void startup.shown()
  sync.start()
  await vi.waitFor(() => {
    if (!sync.engineReady) throw new Error('the engine did not start')
  })
  return runner
}
