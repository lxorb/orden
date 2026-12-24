import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

const kept = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(kept))
const asked: { command: string; args: Record<string, unknown> }[] = []
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  invoke: (command: string, args: Record<string, unknown>) => {
    asked.push({ command, args })
    return Promise.resolve(undefined)
  },
}))
const forgotten = vi.hoisted(() => [] as number[])
vi.mock('../../icons/src/site-icons.svelte', () => ({
  siteIcons: { forgetSince: (since: number) => void forgotten.push(since) },
}))
const { clearData, sinceFor, sitesSince, storesOf } = await import('./clearing')
const { visited } = await import('./visited')
const { placeKept, placeOf } = await import('./place')
const NOW = Date.UTC(2026, 9, 3, 12)
const HOUR = 3_600_000
beforeEach(() => {
  asked.length = 0
})
describe("Chrome's time ranges", () => {
  test('reach back from now, and all time is from the start', () => {
    expect(sinceFor('quarter', NOW)).toBe(NOW - 15 * 60_000)
    expect(sinceFor('hour', NOW)).toBe(NOW - HOUR)
    expect(sinceFor('month', NOW)).toBe(NOW - 28 * 24 * HOUR)
    expect(sinceFor('all', NOW)).toBe(0)
  })
})
describe('whose data', () => {
  test('the store every page shares, and the own store of each web note kept apart that is open, once each', () => {
    expect(storesOf([])).toEqual([null])
    expect(storesOf(['3f9a0c17e2b4d685', null, '3f9a0c17e2b4d685', '0123456789abcdef'])).toEqual([
      null,
      'note_3f9a0c17e2b4d685',
      'note_0123456789abcdef',
    ])
  })
})
describe('the clearing', () => {
  test("asks the engine to clear the range and names the range's sites, then forgets the range's history", async () => {
    visited.saw('old', 'https://old.example/page', 'Old')
    visited.saw('new', 'https://new.example/page', 'New')
    const rows = visited
      .all()
      .map((one) => (one.url.includes('old') ? { ...one, last: NOW - 24 * HOUR } : { ...one, last: NOW }))
    localStorage.setItem('orden:web-visits', JSON.stringify(rows))
    vi.resetModules()
    const fresh = await import('./clearing')
    const { visited: again } = await import('./visited')
    const places = await import('./place')
    places.placeKept('/Notes/New.url', { url: 'https://new.example/page', x: 0, y: 40 })
    places.placeKept('/Notes/Old.url', { url: 'https://old.example/page', x: 0, y: 80 })
    await fresh.clearData({ range: 'hour', history: true, site: true, cache: false }, [], NOW)
    const call = asked.find((one) => one.command === 'web_clear')
    expect(call?.args).toEqual({
      stores: [null],
      clearing: { since: NOW - HOUR, site: true, cache: false },
      sites: ['https://new.example'],
    })
    expect(again.all().map((one) => one.url)).toEqual(['https://old.example/page'])
    expect(places.placeOf('/Notes/New.url')).toBeNull()
    expect(places.placeOf('/Notes/Old.url')?.y).toBe(80)
  })
  test('all time names every site the history has, and nothing that is not a web page', async () => {
    visited.removeSince(0)
    visited.saw('a', 'https://a.example/one', 'A')
    visited.saw('b', 'https://a.example/two', 'A again')
    visited.saw('c', 'http://b.example:8080/', 'B')
    visited.saw('d', 'orden://home', 'Home')
    expect(sitesSince(0).sort()).toEqual(['http://b.example:8080', 'https://a.example'])
    expect(sitesSince(Date.now() + HOUR)).toEqual([])
  })
  test('history alone never reaches the engine, and all time forgets every place', async () => {
    placeKept('/Notes/A.url', { url: 'https://a.example/', x: 0, y: 1 })
    await clearData({ range: 'all', history: true, site: false, cache: false }, [], NOW)
    expect(asked.some((one) => one.command === 'web_clear')).toBe(false)
    expect(visited.all()).toEqual([])
    expect(placeOf('/Notes/A.url')).toBeNull()
  })
  test("the history's range takes the account's Web icons with it, and nothing else does", async () => {
    forgotten.length = 0
    await clearData({ range: 'hour', history: false, site: true, cache: true }, [], NOW)
    expect(forgotten).toEqual([])
    await clearData({ range: 'hour', history: true, site: false, cache: false }, [], NOW)
    expect(forgotten).toEqual([NOW - HOUR])
  })
})
