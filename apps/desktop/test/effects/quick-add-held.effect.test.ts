import { afterEach, expect, test, vi } from 'vitest'
import { fakeLocks } from '../fake-locks'
import { settle } from './settle'

let answer: string | null = null
vi.mock('../../src/lib/platform/src/tauri', async (original) => ({
  ...(await original<typeof import('../../src/lib/platform/src/tauri')>()),
  invoke: vi.fn((command: string) => Promise.resolve(command === 'quick_add_key' ? answer : undefined)),
}))
Object.defineProperty(navigator, 'locks', { configurable: true, value: fakeLocks() })
const { listen } = await import('../../src/lib/quick-add/src/anywhere.svelte')
const { quickAdd } = await import('../../src/lib/quick-add/src/asked.svelte')
let stop: (() => void) | undefined
function elsewhere(key: string, newValue: string) {
  localStorage.setItem(key, newValue)
  window.dispatchEvent(new StorageEvent('storage', { key, newValue, storageArea: localStorage }))
}
afterEach(() => {
  stop?.()
  quickAdd.anywhere.set(true)
  quickAdd.smart.set(true)
})
test('is what the crate holds, not what the switch asks for', async () => {
  quickAdd.anywhere.set(true)
  answer = null
  stop = listen()
  await settle()
  expect(quickAdd.held).toBe(false)
  answer = 'Control+Alt+Space'
  quickAdd.anywhere.set(false)
  await settle()
  quickAdd.anywhere.set(true)
  await settle()
  expect(quickAdd.held).toBe(true)
  answer = null
  quickAdd.anywhere.set(false)
  await settle()
  expect(quickAdd.held).toBe(false)
})
test('a switch turned in another window is heard by the window that holds the key', async () => {
  answer = 'Control+Alt+Space'
  stop = listen()
  await settle()
  expect(quickAdd.held).toBe(true)
  answer = null
  elsewhere('orden:quick-add-anywhere', 'off')
  await settle()
  expect(quickAdd.anywhere.on).toBe(false)
  expect(quickAdd.held).toBe(false)
  elsewhere('orden:quick-add-smart', 'off')
  expect(quickAdd.smart.on).toBe(false)
})
