import { expect, onTestFinished, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { reactive } from '../../../../test/effects/runes.svelte'

const CHAT = `c_${'a'.repeat(32)}`
const world = vi.hoisted(() => ({ asked: 0, down: true }))
const me = { stands: () => true }
vi.mock('../../accounts/src/api', () => ({
  account: { user: { id: 'u1' }, me },
  turnedDown: () => false,
  request: () => {
    world.asked++
    return world.down ? Promise.reject(new Error('503')) : Promise.resolve({ id: 't1' })
  },
}))
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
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
test('what was marked read on a notification stays on the phone until the chats are there to be told', async () => {
  let held = JSON.stringify([{ chat: CHAT, seq: 7 }])
  const pushTaken = vi.fn(() => {
    const said = held
    held = '[]'
    return said
  })
  vi.stubGlobal('__ORDEN_SYSTEM__', { pushTaken })
  onTestFinished(() => void vi.unstubAllGlobals())
  const chats = reactive({ ready: false })
  const marked: [string, number][] = []
  watchTaken(
    () => chats.ready,
    (chat, seq) => marked.push([chat, seq]),
  )
  document.dispatchEvent(new Event('visibilitychange'))
  await settle()
  expect(pushTaken).not.toHaveBeenCalled()
  chats.ready = true
  await vi.waitFor(() => expect(marked).toEqual([[CHAT, 7]]))
})
