import { describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'
import { loadSessionsLeft } from './api'
import { FIRST_SESSION, sessionOf, slotOf, takeSlot } from './slot'

let beside = 0
let living: number[] = []
vi.mock('../../platform/src/api', async (actual) => ({
  ...(await actual<typeof import('../../platform/src/api')>()),
  windowNumber: () => beside,
  livingWindows: () => Promise.resolve(living),
}))
function fakeLocks() {
  const held = new Set<string>()
  return {
    held,
    request(name: string, _options: unknown, run: (lock: object | null) => unknown) {
      if (held.has(name)) return Promise.resolve(run(null))
      held.add(name)
      return Promise.resolve(run({ name }))
    },
  } as unknown as LockManager & { held: Set<string> }
}
describe('a window takes a session of its own', () => {
  test('the first window writes the entry an older build wrote', async () => {
    expect(await takeSlot(fakeLocks())).toBe(0)
    expect(sessionOf(0)).toBe(FIRST_SESSION)
    expect(FIRST_SESSION).toBe('orden:workspace')
  })
  test('the next takes the next, and a slot let go is taken again', async () => {
    const locks = fakeLocks()
    expect(await takeSlot(locks)).toBe(0)
    expect(await takeSlot(locks)).toBe(1)
    expect(await takeSlot(locks)).toBe(2)
    locks.held.delete('orden:window:1')
    expect(await takeSlot(locks)).toBe(1)
    expect(sessionOf(1)).toBe('orden:workspace:1')
  })
  test('where locks are refused every window has its own, and the main one takes what those left that are gone', async () => {
    const storage = memoryStorage()
    vi.stubGlobal('localStorage', storage)
    vi.stubGlobal('navigator', { userAgent: '' })
    const stops = {
      request: (name: string, _options: unknown, run: (lock: object) => unknown) =>
        name.includes('probe') ? Promise.resolve(run({ name })) : Promise.reject(new Error('denied')),
    } as unknown as LockManager
    const slots: number[] = []
    for (const one of [0, 2, 3]) {
      beside = one
      const slot = await takeSlot(one === 3 ? stops : undefined)
      slots.push(slot)
      storage.setItem(
        sessionOf(slot),
        JSON.stringify({ closed: [{ draft: { name: 'n.md', path: null, doc: 'WORDS' } }] }),
      )
    }
    expect([slots[0], new Set(slots).size]).toEqual([0, 3])
    const { takeSessionsLeft } = await loadSessionsLeft()
    const take = vi.fn(() => Promise.resolve())
    living = [0, 2, 3]
    await takeSessionsLeft(0, take)
    living = [0, 3]
    await takeSessionsLeft(slots[2] ?? 0, take)
    expect(take).not.toHaveBeenCalled()
    await takeSessionsLeft(0, take)
    expect(take).toHaveBeenCalledTimes(1)
    expect(slots.map((slot) => storage.getItem(sessionOf(slot)) !== null)).toEqual([true, false, true])
    expect(await takeSlot(fakeLocks()), 'the first is only for the main window').toBe(1)
    beside = 0
    living = []
    vi.unstubAllGlobals()
  })
  test('only a slot entry reads as one', () => {
    expect(slotOf('orden:workspace')).toBe(0)
    expect(slotOf('orden:workspace:3')).toBe(3)
    expect(slotOf('orden:workspace:x')).toBeNull()
    expect(slotOf('orden:workspaces')).toBeNull()
  })
})
