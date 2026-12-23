import { expect, test, vi } from 'vitest'

const { protection } = await import('./protection.svelte')
const { unlocks } = await import('./unlocked.svelte')
test('a password chosen in another window is known here, so this one does not ask for a new one', () => {
  const key = 'orden:protect-passwords'
  const hashed = { n: 16384, r: 8, p: 1, salt: 'c2FsdA==', hash: 'aGFzaA==', at: 1 }
  localStorage.setItem(key, JSON.stringify({ '': hashed }))
  window.dispatchEvent(new StorageEvent('storage', { key }))
  expect(protection.password).not.toBeNull()
})
test('what was unlocked locks again once the window is away for five minutes (#1855)', () => {
  vi.useFakeTimers()
  unlocks.unlock([{ root: '/space', key: 'Plans.md', way: 'password' }])
  window.dispatchEvent(new Event('blur'))
  vi.advanceTimersByTime(5 * 60_000 - 1)
  expect(unlocks.any).toBe(true)
  vi.advanceTimersByTime(1)
  expect(unlocks.any).toBe(false)
  vi.useRealTimers()
})
