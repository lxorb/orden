import { afterEach, expect, test, vi } from 'vitest'
import { fakeLocks } from '../fake-locks'
import { settle } from './settle'

const keys: unknown[] = []
vi.mock('../../src/lib/platform/src/tauri', async (original) => ({
  ...(await original<typeof import('../../src/lib/platform/src/tauri')>()),
  invoke: vi.fn((command: string, args?: { key?: string | null }) => {
    if (command === 'quick_add_key') keys.push(args?.key)
    return Promise.resolve()
  }),
}))
Object.defineProperty(navigator, 'locks', { configurable: true, value: fakeLocks() })
const { quickAdd, quickAnywhere } = await import('../../src/lib/quick-add/src/api')
const { listen } = await quickAnywhere()
let stop: (() => void) | undefined
function elsewhere(key: string, newValue: string) {
  localStorage.setItem(key, newValue)
  window.dispatchEvent(new StorageEvent('storage', { key, newValue, storageArea: localStorage }))
}
afterEach(() => {
  quickAdd.anywhere.set(true)
  quickAdd.smart.set(true)
})
test('the key works from any app while the switch is on, here or in another window, and as long as this one lives', async () => {
  const held = () => keys.at(-1) ?? null
  stop = listen()
  await settle()
  const key = held()
  expect(key).toEqual(expect.any(String))
  quickAdd.anywhere.set(false)
  await settle()
  expect(held()).toBeNull()
  quickAdd.anywhere.set(true)
  await settle()
  expect(held()).toBe(key)
  elsewhere('orden:quick-add-anywhere', 'off')
  await settle()
  expect(held()).toBeNull()
  elsewhere('orden:quick-add-anywhere', 'on')
  await settle()
  expect(held()).toBe(key)
  elsewhere('orden:quick-add-smart', 'off')
  expect(quickAdd.smart.on).toBe(false)
  stop()
  await settle()
  expect(held()).toBeNull()
})
