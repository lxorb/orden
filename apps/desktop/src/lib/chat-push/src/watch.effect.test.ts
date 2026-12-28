import { expect, onTestFinished, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { reactive } from '../../../../test/effects/runes.svelte'

const CHAT = `c_${'a'.repeat(32)}`
const world = vi.hoisted(() => ({ asked: 0, down: true }))
const me = { stands: () => true }
vi.mock('../../accounts/src/api', () => ({
  account: { user: { id: 'u1' }, me },
  request: () => {
    world.asked++
    return world.down ? Promise.reject(new Error('503')) : Promise.resolve({ id: 't1' })
  },
}))
vi.mock('../../platform/src/api', () => ({
  wordSaid: () => Promise.resolve('word'),
}))
const { watchPush, watchTaken } = await import('./api')
test('a phone the server could not register is registered once the server is reached again, with the app never left', async () => {
  vi.stubGlobal('__ORDEN_SYSTEM__', { pushToken: () => 'fcm-1' })
  onTestFinished(() => void vi.unstubAllGlobals())
  watchPush('chat')
  await vi.waitFor(() => expect(world.asked).toBe(1))
  world.down = false
  window.dispatchEvent(new Event('online'))
  await vi.waitFor(() => expect(localStorage.getItem('orden:chat-push')).toContain('t1'))
  window.dispatchEvent(new Event('online'))
  document.dispatchEvent(new Event('visibilitychange'))
  await settle()
  expect(world.asked).toBe(2)
})
test('what was marked read on a notification stays on the phone until the chats have kept it', async () => {
  const pushReads = vi.fn(() => JSON.stringify([{ chat: CHAT, message: 'm7', seq: 7 }]))
  const pushReadTaken = vi.fn()
  vi.stubGlobal('__ORDEN_SYSTEM__', { pushReads, pushReadTaken })
  onTestFinished(() => void vi.unstubAllGlobals())
  const chats = reactive({ ready: false })
  const mark = vi.fn(() => Promise.resolve(false))
  watchTaken(() => chats.ready, mark)
  document.dispatchEvent(new Event('visibilitychange'))
  await settle()
  expect(pushReads).not.toHaveBeenCalled()
  chats.ready = true
  await vi.waitFor(() => expect(mark).toHaveBeenCalledWith(CHAT, 7))
  await settle()
  expect(pushReadTaken).not.toHaveBeenCalled()
  mark.mockResolvedValue(true)
  document.dispatchEvent(new Event('visibilitychange'))
  await vi.waitFor(() => expect(pushReadTaken).toHaveBeenCalledWith('word', JSON.stringify({ chat: CHAT, seq: 7 })))
})
