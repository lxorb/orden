import { expect, onTestFinished, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'

const world = vi.hoisted(() => ({ asked: 0, down: true, opened: () => undefined }))
const me = { stands: () => true }
vi.mock('../../accounts/src/api', () => ({
  account: { user: { id: 'u1' }, me },
  request: () => {
    world.asked++
    return world.down ? Promise.reject(new Error('503')) : Promise.resolve({ id: 't1' })
  },
}))
vi.mock('../../hub/src/api', () => ({ hub: { opened: (run: () => undefined) => (world.opened = run) } }))
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  wordSaid: () => Promise.resolve('word'),
}))
const { watchPush } = await import('./api')
test('a phone the server could not register is registered once the server is reached again, with the app never left', async () => {
  vi.stubGlobal('__ORDEN_SYSTEM__', { pushToken: () => 'fcm-1' })
  onTestFinished(() => void vi.unstubAllGlobals())
  watchPush('chat')
  await vi.waitFor(() => expect(world.asked).toBe(1))
  world.down = false
  world.opened()
  await vi.waitFor(() => expect(localStorage.getItem('orden:chat-push')).toContain('t1'))
  world.opened()
  document.dispatchEvent(new Event('visibilitychange'))
  await settle()
  expect(world.asked).toBe(2)
})
