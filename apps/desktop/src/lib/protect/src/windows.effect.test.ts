import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('./synced', () => ({
  pushWays: () => Promise.resolve(),
  pushPassword: () => Promise.resolve(),
}))
localStorage.setItem('orden:protect-relock', '-1')
const { protection, STORAGE_KEY } = await import('./protection.svelte')
const { unlocks } = await import('./unlocked.svelte')
const ROOT = '/space'
function anotherWindowWrote(key: string, value: string) {
  localStorage.setItem(key, value)
  window.dispatchEvent(new StorageEvent('storage', { key }))
}
describe('protection set in another window', () => {
  afterEach(() => {
    protection.set(ROOT, `${ROOT}/Inside`, null)
    protection.set(ROOT, `${ROOT}/Plans.md`, null)
    localStorage.clear()
  })
  test('locks here too, and is kept when this window protects something else', () => {
    const other = { [ROOT]: { ways: { Inside: 'password' }, account: null, sent: false } }
    anotherWindowWrote(STORAGE_KEY, JSON.stringify(other))
    expect(protection.locked(`${ROOT}/Inside/Diary.md`)).toBe(true)
    protection.set(ROOT, `${ROOT}/Plans.md`, 'password')
    expect(protection.ways(ROOT)).toEqual({ Inside: 'password', 'Plans.md': 'password' })
  })
  test('brings its password, so this window does not ask for a new one', () => {
    const hashed = { n: 16384, r: 8, p: 1, salt: 'c2FsdA==', hash: 'aGFzaA==', at: 1 }
    anotherWindowWrote('orden:protect-passwords', JSON.stringify({ '': hashed }))
    expect(protection.password).not.toBeNull()
  })
})
describe('a relock time an older Orden stored (#1855)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    unlocks.lockAll()
  })
  afterEach(() => {
    unlocks.lockAll()
    vi.useRealTimers()
    localStorage.clear()
  })
  test('is ignored, here and from another window: locks come back after five minutes away', () => {
    const note = { root: ROOT, key: 'Plans.md', way: 'password' as const }
    unlocks.unlock([note])
    anotherWindowWrote('orden:protect-relock', '-1')
    unlocks.away()
    vi.advanceTimersByTime(5 * 60_000 - 1)
    expect(unlocks.any).toBe(true)
    vi.advanceTimersByTime(1)
    expect(unlocks.any).toBe(false)
  })
})
