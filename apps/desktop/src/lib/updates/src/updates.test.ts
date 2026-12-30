import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'

const HOUR = 60 * 60 * 1000
const EVERY = 6 * HOUR
const QUIET = 5000
const TICKS = 20 * 60 * 1000
const world = vi.hoisted(() => ({
  version: null as string | null,
  looks: 0,
  channels: [] as string[],
  slow: false,
  land: null as (() => void) | null,
  managed: null as string | null,
  stand: 'new',
  fetches: 0,
  fails: false,
  fetched: null as Promise<void> | null,
  byHand: null as { version: string } | null,
}))
vi.mock('./news', () => ({ newsSince: () => null, newsByHand: () => world.byHand }))
vi.mock('./updater', () => ({
  asChannel: (value: unknown) => (value === 'unstable' ? 'unstable' : 'stable'),
  look: (channel: string) => {
    world.looks++
    world.channels.push(channel)
    const { version, stand, managed } = world
    const own = stand === 'new' ? 'loading' : stand === 'fetched' ? 'ready' : stand
    const card = version === null ? { kind: 'latest' } : { kind: managed ?? own, version }
    if (!world.slow) return Promise.resolve(card)
    return new Promise((resolve) => (world.land = () => resolve(card)))
  },
  fetchUpdate: async (_: string, version: string) => {
    world.fetches++
    const kind = world.fails ? 'unloaded' : 'ready'
    await world.fetched
    return { kind, version }
  },
}))
const storage = memoryStorage()
const heard = new Map<string, Set<() => void>>()
function stubWindow() {
  heard.clear()
  vi.stubGlobal('window', {
    addEventListener: (name: string, listener: () => void) => {
      const listeners = heard.get(name) ?? new Set<() => void>()
      listeners.add(listener)
      heard.set(name, listeners)
    },
    removeEventListener: (name: string, listener: () => void) => {
      heard.get(name)?.delete(listener)
    },
  })
}
const fire = (name: string) => {
  for (const listener of heard.get(name) ?? []) listener()
}
const settle = () => vi.advanceTimersByTimeAsync(0)
const asleep = (span: number) => vi.setSystemTime(Date.now() + span)
let updates: (typeof import('./updates.svelte'))['updates']
const shown = (store = updates) => (store.card && 'version' in store.card ? store.card.version : null)
const stops: (() => void)[] = []
const started = async (store = updates) => {
  stops.push(store.start())
  await settle()
}
beforeEach(async () => {
  vi.useFakeTimers()
  Object.assign(world, {
    looks: 0,
    version: null,
    channels: [],
    slow: false,
    land: null,
    managed: null,
    stand: 'new',
    fetches: 0,
    fails: false,
    fetched: null,
  })
  storage.clear()
  stubWindow()
  vi.stubGlobal('localStorage', storage)
  vi.resetModules()
  vi.doMock('../../platform/src/tauri', () => ({ isDesktop: true }))
  updates = (await import('./updates.svelte')).updates
})
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
describe('looking for a new version', () => {
  test('looks once as the app comes up', async () => {
    await started()
    expect(world.looks).toBe(1)
  })
  test('looks again every few hours while the app runs', async () => {
    await started()
    await vi.advanceTimersByTimeAsync(3 * HOUR)
    expect(world.looks).toBe(1)
    await vi.advanceTimersByTimeAsync(3 * HOUR)
    expect(world.looks).toBe(2)
    await vi.advanceTimersByTimeAsync(EVERY)
    expect(world.looks).toBe(3)
  })
  test('looks when the window is come back to after that long away', async () => {
    await started()
    asleep(EVERY)
    fire('focus')
    await settle()
    expect(world.looks).toBe(2)
  })
  test('does not look again for coming back a moment later', async () => {
    await started()
    fire('focus')
    fire('focus')
    await settle()
    expect(world.looks).toBe(1)
  })
  test('looks once per interval however many things ask', async () => {
    await started()
    asleep(EVERY)
    fire('focus')
    fire('focus')
    await vi.advanceTimersByTimeAsync(TICKS)
    expect(world.looks).toBe(2)
  })
  test('asked for by name, it looks whatever the clock says', async () => {
    await started()
    await updates.check()
    expect(world.looks).toBe(2)
  })
  test('stops looking when the app goes down', async () => {
    const stop = updates.start()
    await settle()
    stop()
    asleep(EVERY)
    fire('focus')
    await vi.advanceTimersByTimeAsync(2 * EVERY)
    expect(world.looks).toBe(1)
  })
  test('looks for nothing at all on the web or a phone', async () => {
    vi.resetModules()
    vi.doMock('../../platform/src/tauri', () => ({ isDesktop: false }))
    const web = (await import('./updates.svelte')).updates
    const stop = web.start()
    await vi.advanceTimersByTimeAsync(2 * EVERY)
    expect(world.looks).toBe(0)
    expect([...heard.keys()]).toEqual(['storage'])
    stop()
  })
})
describe('what a look finds', () => {
  test('is offered as soon as it is found, when nobody is typing', async () => {
    world.version = '1.4.0'
    await started()
    expect(shown()).toBe('1.4.0')
  })
  test('waits for a pause in the typing rather than landing mid-word', async () => {
    await started()
    world.version = '1.4.0'
    asleep(EVERY)
    fire('keydown')
    fire('focus')
    await settle()
    expect(shown()).toBe(null)
    await vi.advanceTimersByTimeAsync(1000)
    fire('keydown')
    await vi.advanceTimersByTimeAsync(QUIET - 1000)
    expect(shown()).toBe(null)
    await vi.advanceTimersByTimeAsync(QUIET)
    expect(shown()).toBe('1.4.0')
  })
  test('is not taken away by a later look that finds nothing', async () => {
    world.version = '1.4.0'
    await started()
    expect(shown()).toBe('1.4.0')
    world.version = null
    asleep(EVERY)
    fire('focus')
    await settle()
    expect(shown()).toBe('1.4.0')
  })
  test('is offered again after the channel changed and the new stream has one', async () => {
    await started()
    world.version = '0.6.1-84'
    updates.setChannel('unstable')
    await settle()
    expect(shown()).toBe('0.6.1-84')
  })
  test('dismissed, it stays dismissed', async () => {
    world.version = '1.4.0'
    await started()
    updates.dismiss()
    expect(shown()).toBe(null)
    asleep(EVERY)
    fire('focus')
    await vi.advanceTimersByTimeAsync(2 * EVERY)
    expect(world.looks).toBeGreaterThan(1)
    expect(shown()).toBe(null)
  })
})
describe('asked for by name', () => {
  test('brings back the notice Later put away', async () => {
    world.version = '1.4.0'
    await started()
    updates.dismiss()
    await updates.check()
    expect(shown()).toBe('1.4.0')
  })
  test('shows what it finds at once, straight after a key', async () => {
    await started()
    world.version = '1.4.0'
    fire('keydown')
    await updates.check()
    expect(shown()).toBe('1.4.0')
  })
  test('says what it found at once, and only then downloads', async () => {
    await started()
    let landed: () => void = () => undefined
    world.fetched = new Promise((resolve) => (landed = resolve))
    world.version = '1.4.0'
    const checked = updates.check()
    await settle()
    expect(updates.card).toEqual({ kind: 'loading', version: '1.4.0' })
    fire('keydown')
    landed()
    await checked
    expect(updates.card).toEqual({ kind: 'ready', version: '1.4.0' })
  })
  test('put away while it downloads, it stays away', async () => {
    await started()
    let landed: () => void = () => undefined
    world.fetched = new Promise((resolve) => (landed = resolve))
    world.version = '1.4.0'
    const checked = updates.check()
    await settle()
    updates.dismiss()
    landed()
    await checked
    expect(updates.card).toBe(null)
  })
  test.each([
    ['nothing new', null, false, { kind: 'latest' }],
    ['a download that breaks off', '1.4.0', true, { kind: 'unloaded', version: '1.4.0' }],
  ])('says %s, which a look of its own keeps to itself', async (_, version, fails, card) => {
    Object.assign(world, { version, fails })
    await started()
    expect(updates.card).toBe(null)
    await updates.check()
    expect(updates.card).toEqual(card)
  })
  test('a version too old to update itself says so and downloads nothing', async () => {
    Object.assign(world, { version: '1.6.0', stand: 'old' })
    await started()
    expect(updates.card).toEqual({ kind: 'old', version: '1.6.0' })
    await updates.check()
    expect(updates.card).toEqual({ kind: 'old', version: '1.6.0' })
    expect(world.fetches).toBe(0)
  })
})
describe('the channel', () => {
  test('is the releases for a machine that has never chosen', async () => {
    await started()
    expect(updates.channel).toBe('stable')
    expect(world.channels).toEqual(['stable'])
  })
  test('is looked on straight away when it changes', async () => {
    await started()
    updates.setChannel('unstable')
    await settle()
    expect(world.channels).toEqual(['stable', 'unstable'])
  })
  test('costs nothing when it is set to what it already is', async () => {
    await started()
    updates.setChannel('stable')
    await settle()
    expect(world.looks).toBe(1)
  })
  test('is remembered on the machine, so the next start follows the same one', async () => {
    const stop = updates.start()
    await settle()
    updates.setChannel('unstable')
    await settle()
    stop()
    expect(storage.getItem('orden:channel')).toBe('unstable')
    vi.resetModules()
    vi.doMock('../../platform/src/tauri', () => ({ isDesktop: true }))
    const next = (await import('./updates.svelte')).updates
    expect(next.channel).toBe('unstable')
  })
  test('throws away the build downloaded from the stream that was left', async () => {
    world.version = '1.4.0'
    await started()
    expect(shown()).toBe('1.4.0')
    world.version = null
    updates.setChannel('unstable')
    await settle()
    expect(shown()).toBe(null)
  })
  test('drops what a download already in flight brings from the old stream', async () => {
    world.version = '1.4.0'
    let landed: () => void = () => undefined
    world.fetched = new Promise((resolve) => (landed = resolve))
    await started()
    world.version = null
    updates.setChannel('unstable')
    await settle()
    landed()
    await settle()
    expect(updates.card).toBe(null)
  })
  test('drops what a look already in flight brings back from the old stream', async () => {
    world.slow = true
    world.version = '1.4.0'
    await started()
    const old = world.land
    world.slow = false
    world.version = '0.7.0-12'
    updates.setChannel('unstable')
    await settle()
    old?.()
    await settle()
    expect(world.channels).toEqual(['stable', 'unstable'])
    expect(shown()).toBe('0.7.0-12')
  })
})
describe('where a package manager keeps the install', () => {
  async function relaunch() {
    vi.resetModules()
    vi.doMock('../../platform/src/tauri', () => ({ isDesktop: true }))
    return (await import('./updates.svelte')).updates
  }
  test('says what is out, as news', async () => {
    world.managed = 'news'
    world.version = '1.4.0'
    await started()
    expect(updates.card).toEqual({ kind: 'news', version: '1.4.0' })
  })
  test('says it once, not again on the next launch', async () => {
    world.managed = 'news'
    world.version = '1.4.0'
    const stop = updates.start()
    await settle()
    expect(shown()).toBe('1.4.0')
    stop()
    const next = await relaunch()
    await started(next)
    expect(world.looks).toBe(2)
    expect(shown(next)).toBe(null)
  })
  test('nor later in the same run, once it has gone', async () => {
    world.managed = 'news'
    world.version = '1.4.0'
    await started()
    updates.dismiss()
    asleep(EVERY)
    fire('focus')
    await settle()
    expect(world.looks).toBe(2)
    expect(shown()).toBe(null)
  })
  test('says the next version when it comes', async () => {
    world.managed = 'news'
    world.version = '1.4.0'
    await started()
    updates.dismiss()
    world.version = '1.5.0'
    asleep(EVERY)
    fire('focus')
    await settle()
    expect(shown()).toBe('1.5.0')
  })
  test('asked for by name, says it again', async () => {
    world.managed = 'news'
    world.version = '1.4.0'
    const stop = updates.start()
    await settle()
    stop()
    const next = await relaunch()
    await started(next)
    await next.check()
    expect(shown(next)).toBe('1.4.0')
  })
  test('a .deb or an .rpm is offered the update on the next launch too', async () => {
    world.managed = 'system'
    world.version = '1.4.0'
    const stop = updates.start()
    await settle()
    expect(updates.card).toEqual({ kind: 'system', version: '1.4.0' })
    stop()
    const next = await relaunch()
    await started(next)
    expect(shown(next)).toBe('1.4.0')
    expect(storage.getItem('orden:update-told')).toBe(null)
  })
  test('an install that updates itself is offered the update as before', async () => {
    world.version = '1.4.0'
    await started()
    expect(updates.card).toEqual({ kind: 'ready', version: '1.4.0' })
    expect(storage.getItem('orden:update-told')).toBe(null)
  })
})
describe('the news opened by hand', () => {
  test('comes up with what the build carries', async () => {
    world.byHand = { version: '1.4.0' }
    await updates.showNews()
    expect(updates.news).toEqual({ version: '1.4.0' })
    world.byHand = null
  })
})
