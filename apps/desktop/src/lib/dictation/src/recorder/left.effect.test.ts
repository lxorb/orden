import { expect, test, vi } from 'vitest'
import { settle } from '../../../../../test/effects/settle'

const finishLeft = vi.hoisted(() => vi.fn(() => Promise.resolve()))
vi.mock('./finish', () => ({ finishLeft }))
const { account } = await import('../../../accounts/src/api')
const { workspace } = await import('../../../workspace/src/api')
const { watchLeft } = await import('./left.svelte')
const { sync } = await import('../../../sync-store/src/api')
test('what was left is tried again at a sign-in, after a sync, and when another space is here', async () => {
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/space' }])
  watchLeft()
  await settle()
  expect(finishLeft).toHaveBeenCalledTimes(1)
  account.user = { id: 'anna', email: 'anna@example.com', name: 'Anna' }
  await settle()
  expect(finishLeft).toHaveBeenCalledTimes(2)
  sync.light.lastSyncedAt = 1
  await settle()
  expect(finishLeft).toHaveBeenCalledTimes(3)
  workspace.changeSpaces((all) => [...all, { id: 'o', name: 'Other', root: '/other' }])
  await settle()
  expect(finishLeft).toHaveBeenCalledTimes(4)
})
