import { expect, test, vi } from 'vitest'
import { settle } from '../../../../../test/effects/settle'

const finishLeft = vi.hoisted(() => vi.fn(() => Promise.resolve()))
vi.mock('./finish', () => ({ finishLeft }))
const { account } = await import('../../../accounts/src/api')
const { workspace } = await import('../../../workspace/src/api')
const { watchLeft } = await import('./left.svelte')
const { syncRuns } = await import('../../../../../test/sync-runs')
test('what was left is tried again at a sign-in, once the engine runs, after a sync, and when another space is here', async () => {
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/space' }])
  watchLeft()
  await settle()
  expect(finishLeft).toHaveBeenCalledTimes(1)
  account.user = { id: 'anna', email: 'anna@example.com', name: 'Anna' }
  await settle()
  expect(finishLeft).toHaveBeenCalledTimes(2)
  const runner = await syncRuns()
  await settle()
  expect(finishLeft).toHaveBeenCalledTimes(3)
  runner.lastSyncedAt = 1
  await settle()
  expect(finishLeft).toHaveBeenCalledTimes(4)
  workspace.changeSpaces((all) => [...all, { id: 'o', name: 'Other', root: '/other' }])
  await settle()
  expect(finishLeft).toHaveBeenCalledTimes(5)
})
