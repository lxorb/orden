import { afterEach, beforeAll, beforeEach, vi } from 'vitest'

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
