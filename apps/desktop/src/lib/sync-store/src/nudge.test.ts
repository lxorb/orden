import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'
import { comesBack, goesAway } from '../../../../test/away'
import { elapse } from '../../../../test/effects/settle'

vi.mock('../../platform/src/api', async (original) =>
  (await import('../../../../test/away')).awayFrom(await original<typeof import('../../platform/src/api')>()),
)
const held = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(held))
const { firstEngineFor } = await import('./first-engine.svelte')
const { account } = await import('../../accounts/src/api')
await import('../../space-owed/src/api')
const page = Object.assign(new EventTarget(), { hidden: false })
vi.stubGlobal('document', page)
vi.stubGlobal('window', new EventTarget())
let engine: ReturnType<typeof firstEngineFor>
beforeEach(() => {
  engine = firstEngineFor({ id: 'u1', email: 'one@example.com', name: 'One', syncVersion: 1 })
})
afterEach(() => {
  void engine.rest()
  vi.useRealTimers()
})
function passes() {
  const seen = { started: 0, finish: () => undefined as unknown }
  let busy = false
  engine.run = () => {
    if (busy) return Promise.resolve(false)
    busy = true
    seen.started += 1
    return new Promise<boolean>((done) => {
      seen.finish = () => {
        busy = false
        done(false)
      }
    })
  }
  return seen
}
function shown(on: boolean) {
  page.hidden = !on
  if (!on) goesAway()
  page.dispatchEvent(new Event('visibilitychange'))
  if (on) comesBack()
}
describe('a nudge', () => {
  test('while a pass runs brings the next pass seconds after it, not at the next poll', async () => {
    vi.useFakeTimers()
    const seen = passes()
    engine.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(seen.started).toBe(1)
    engine.nudge()
    await vi.advanceTimersByTimeAsync(100)
    seen.finish()
    await vi.advanceTimersByTimeAsync(2_000)
    expect(seen.started).toBe(2)
    seen.finish()
  })
  test('as the phone puts the app in the background still sends what was written, then sync rests', async () => {
    vi.useFakeTimers()
    const seen = passes()
    engine.start()
    await elapse(0)
    seen.finish()
    await elapse(0)
    engine.nudge()
    shown(false)
    await elapse(2_000)
    expect(seen.started).toBe(2)
    seen.finish()
    await elapse(60 * 60_000)
    expect(seen.started).toBe(2)
    shown(true)
    await elapse(0)
    expect(seen.started).toBe(3)
    seen.finish()
  })
})
describe('sync on a phone with the app in the background', () => {
  test('tries again to send what the account did not take, less and less often, and rests once it is sent', async () => {
    vi.useFakeTimers()
    let online = false
    let tried = 0
    engine.run = () => {
      tried += 1
      if (!online) return Promise.reject(new Error('offline'))
      engine.status = 'idle'
      return Promise.resolve(false)
    }
    engine.start()
    await elapse(0)
    engine.nudge()
    shown(false)
    await elapse(60 * 60_000)
    expect(tried).toBeGreaterThan(5)
    expect(tried).toBeLessThan(20)
    online = true
    const before = tried
    await elapse(10 * 60_000)
    expect(tried).toBe(before + 1)
    await elapse(2 * 60 * 60_000)
    expect(tried).toBe(before + 1)
  })
  test('polls on for a space name the account has not heard, and rests once it has', async () => {
    vi.useFakeTimers()
    let tried = 0
    engine.run = () => {
      tried += 1
      return Promise.resolve(false)
    }
    account.user = { id: 'u1' } as never
    held.set('orden:space-names-owed', JSON.stringify({ u1: { s1: 'Plans' } }))
    engine.start()
    await elapse(0)
    shown(false)
    await elapse(60 * 60_000)
    expect(tried).toBeGreaterThan(1)
    held.clear()
    const before = tried
    await elapse(60 * 60_000)
    expect(tried).toBe(before)
    account.user = null
  })
  test('polls no more until the app is back, and passes at once then', async () => {
    vi.useFakeTimers()
    const seen = passes()
    engine.start()
    await elapse(0)
    seen.finish()
    shown(false)
    await elapse(60 * 60_000)
    expect(seen.started).toBe(1)
    shown(true)
    await elapse(0)
    expect(seen.started).toBe(2)
    seen.finish()
    await elapse(1000)
    expect(seen.started).toBe(2)
  })
})
