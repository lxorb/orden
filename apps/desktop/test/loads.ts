import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest'

type Timer = ReturnType<typeof setTimeout>
const pending = new Set<Timer>()
const realTimeout = globalThis.setTimeout
const realInterval = globalThis.setInterval
const realClearTimeout = globalThis.clearTimeout
const realClearInterval = globalThis.clearInterval
function wrapped<T extends (...args: never[]) => unknown>(real: T, made: T): T {
  return Object.assign(made, real)
}
globalThis.setTimeout = wrapped(realTimeout, ((run: (...args: unknown[]) => void, ms?: number, ...rest: unknown[]) => {
  const timer: Timer = realTimeout(
    (...args: unknown[]) => {
      pending.delete(timer)
      run(...args)
    },
    ms,
    ...rest,
  )
  pending.add(timer)
  return timer
}) as typeof setTimeout)
globalThis.setInterval = wrapped(realInterval, ((
  run: (...args: unknown[]) => void,
  ms?: number,
  ...rest: unknown[]
) => {
  const timer: Timer = realInterval(run, ms, ...rest)
  pending.add(timer)
  return timer
}) as typeof setInterval)
globalThis.clearTimeout = wrapped(realClearTimeout, ((timer?: Timer) => {
  if (timer !== undefined) pending.delete(timer)
  realClearTimeout(timer)
}) as typeof clearTimeout)
globalThis.clearInterval = wrapped(realClearInterval, ((timer?: Timer) => {
  if (timer !== undefined) pending.delete(timer)
  realClearInterval(timer)
}) as typeof clearInterval)
afterAll(() => {
  for (const timer of pending) {
    realClearTimeout(timer)
    realClearInterval(timer)
  }
  pending.clear()
})

type Name = 'localStorage' | 'sessionStorage'
const NAMES: readonly Name[] = ['localStorage', 'sessionStorage']
const PROBE = 'orden:test-storage-probe'
const first = new WeakMap<object, [string, string][]>()
function storageOf(name: Name): Partial<Storage> | null {
  const one: unknown = (globalThis as Record<string, unknown>)[name]
  if (!one || typeof one !== 'object' || !('getItem' in one) || typeof one.getItem !== 'function') return null
  const own = (globalThis as { Storage?: unknown }).Storage
  if (typeof own === 'function' && one instanceof own) return null
  return one as Partial<Storage>
}
const whole = (one: Partial<Storage>): one is Storage =>
  typeof one.length === 'number' && typeof one.key === 'function' && typeof one.clear === 'function'
function holds(one: Partial<Storage>): boolean {
  if (!one.setItem || !one.getItem) return false
  try {
    one.setItem(PROBE, '1')
  } catch {
    return false
  }
  const kept = one.getItem(PROBE) === '1'
  one.removeItem?.(PROBE)
  return kept
}
function entries(one: Storage): [string, string][] {
  const keys = Array.from({ length: one.length }, (_, at) => one.key(at)).filter((key) => key !== null)
  return keys.map((key) => [key, one.getItem(key) ?? ''])
}
beforeAll(() => {
  for (const name of NAMES) {
    const one = storageOf(name)
    if (!one) continue
    if (whole(one)) first.set(one, entries(one))
    else if (holds(one)) {
      throw new Error(
        `${name} is stubbed for the whole file with a store that keeps values but cannot be listed and cleared, so one test would see what the test before it kept; stub it with memoryStorage() from apps/desktop/test/disk.ts, or a store with length, key and clear`,
      )
    }
  }
})
beforeEach(() => {
  for (const name of NAMES) {
    const one = storageOf(name)
    if (!one || !whole(one)) continue
    const kept = first.get(one)
    if (!kept) {
      first.set(one, entries(one))
      continue
    }
    const now = entries(one)
    if (now.length === kept.length && kept.every(([key, value]) => one.getItem(key) === value)) continue
    one.clear()
    for (const [key, value] of kept) one.setItem(key, value)
  }
})
afterEach(() => vi.dynamicImportSettled())
const waitFor = vi.waitFor
vi.waitFor = (check, options) => waitFor(check, typeof options === 'number' ? options : { timeout: 10_000, ...options })

const LIVE = /(^|\.)orden\.so$/
const realFetch = globalThis.fetch
globalThis.fetch = wrapped(realFetch, (input: string | URL | Request, init?: RequestInit) =>
  LIVE.test(new URL(input instanceof Request ? input.url : input, 'http://localhost').hostname)
    ? Promise.reject(new TypeError('a test may not reach the live server'))
    : realFetch(input, init),
)
const RealSocket = globalThis.WebSocket as typeof WebSocket | undefined
if (RealSocket) {
  globalThis.WebSocket = class extends RealSocket {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(LIVE.test(new URL(url).hostname) ? 'ws://127.0.0.1:9/' : url, protocols)
    }
  }
}
