import { afterAll, afterEach, beforeEach, vi } from 'vitest'
import { memoryStorage } from './storage'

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

const own = new WeakSet<object>()
const first = new WeakMap<object, [string, string][]>()
function give(kept: [string, string][] = []) {
  const one = memoryStorage(new Map(kept))
  own.add(one)
  first.set(one, kept)
  Object.defineProperty(globalThis, 'localStorage', { value: one, configurable: true, writable: true })
}
const whole = (one: Partial<Storage> | undefined): one is Storage =>
  typeof one?.length === 'number' && typeof one.key === 'function' && typeof one.clear === 'function'
const entries = (one: Storage) =>
  Array.from({ length: one.length }, (_, at) => one.key(at) ?? '').map((key): [string, string] => [
    key,
    one.getItem(key) ?? '',
  ])
give()
let started = false
beforeEach(() => {
  const one = globalThis.localStorage as Partial<Storage> | undefined
  if (!whole(one)) return
  const kept = started ? (first.get(one) ?? entries(one)) : entries(one)
  started = true
  if (own.has(one)) return give(kept)
  first.set(one, kept)
  const now = entries(one)
  if (now.length === kept.length && kept.every(([key, value]) => one.getItem(key) === value)) return
  one.clear()
  for (const [key, value] of kept) one.setItem(key, value)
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
