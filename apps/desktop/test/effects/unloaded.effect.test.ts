import { type Component, flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { held, latched, reloading } from '../../src/lib/ui-kit/src/api'
import Dropping from './Dropping.svelte'
import Parts from './Parts.svelte'
import { elapse } from './settle'

const PAGE = '<script type="module" src="/same.js"></script>'
document.head.insertAdjacentHTML('beforeend', PAGE)
let offline = true
let inReach = false
let reload: ReturnType<typeof vi.fn>
const lazy = () =>
  vi.fn(() =>
    offline
      ? Promise.reject(new TypeError('Failed to fetch dynamically imported module'))
      : Promise.resolve({ default: Dropping }),
  )
const there = () => Promise.resolve(Dropping)
const stops: (() => unknown)[] = []
let host: HTMLElement
beforeEach(() => {
  vi.useFakeTimers()
  offline = true
  inReach = false
  reload = vi.fn()
  vi.stubGlobal('fetch', () =>
    inReach ? Promise.resolve(new Response(PAGE)) : Promise.reject(new TypeError('Failed to fetch')),
  )
  vi.stubGlobal('location', { reload, href: 'http://localhost/', search: '' })
  host = document.body.appendChild(document.createElement('div'))
})
afterEach(async () => {
  offline = false
  reloading.offered = false
  reloading.again()
  await settled()
  for (const stop of stops.splice(0)) await stop()
  host.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
async function settled() {
  flushSync()
  await elapse(2000)
  flushSync()
}
async function shown(doors: Partial<Record<'part' | 'mark' | 'menu', () => Promise<Component>>>) {
  const app = mount(Parts, { target: host, props: { part: there, mark: there, menu: there, ...doors } })
  stops.push(() => unmount(app))
  await settled()
}
const at = (where: string) => host.querySelector(where)
const button = (where: string) => at(`${where} button`) as HTMLButtonElement
const watch = (settle = () => Promise.resolve(true)) => stops.push(reloading.watch(settle))

test('a part that did not load says so in its place, and Retry brings it', async () => {
  await shown({ part: held(lazy()) })
  expect(at('[data-part]')?.textContent).toContain('Could not load.')
  expect(button('[data-part]').textContent).toBe('Retry')
  expect(at('[data-corner]')).toBeNull()
  offline = false
  button('[data-part]').click()
  await settled()
  expect(at('[data-part] [role=alert]')).toBeNull()
  expect(at('[data-part]')?.firstElementChild).not.toBeNull()
})
test('a Retry that fails says so again, and one that works brings every part', async () => {
  const load = lazy()
  await shown({ part: held(load), mark: held(lazy()) })
  button('[data-part]').click()
  await settled()
  expect(load).toHaveBeenCalledTimes(4)
  expect(button('[data-part]').textContent).toBe('Retry')
  offline = false
  button('[data-part]').click()
  await settled()
  expect(at('[data-mark]')?.firstElementChild).not.toBeNull()
})
test('the network coming back tries once by itself', async () => {
  watch()
  const load = lazy()
  await shown({ part: held(load) })
  expect(load).toHaveBeenCalledTimes(2)
  offline = false
  window.dispatchEvent(new Event('online'))
  await settled()
  expect(at('[data-part] [role=alert]')).toBeNull()
  expect(load).toHaveBeenCalledTimes(3)
  window.dispatchEvent(new Event('online'))
  await settled()
  expect(load).toHaveBeenCalledTimes(3)
})
test('an ornament that did not load says nothing', async () => {
  await shown({ mark: held(lazy()) })
  expect(at('[role=alert]')).toBeNull()
})
test('a menu that did not load says so in the corner, and Retry opens it', async () => {
  await shown({ menu: held(lazy()) })
  expect(at('[data-menu]')).toBeNull()
  offline = false
  button('[data-corner]').click()
  await settled()
  expect(at('[data-menu]')).not.toBeNull()
  expect(at('[data-corner]')).toBeNull()
})
test('a sheet somebody asked for says so in the corner, waits for Retry, then answers who asked', async () => {
  watch()
  await shown({})
  const sheet = latched(lazy())
  const heard = vi.fn()
  void sheet.ask().then(heard)
  await settled()
  expect(button('[data-corner]').textContent).toBe('Retry')
  offline = false
  window.dispatchEvent(new Event('online'))
  await settled()
  expect(sheet.asked).toBeNull()
  button('[data-corner]').click()
  await settled()
  expect(heard).toHaveBeenCalledExactlyOnceWith(Dropping)
  expect(sheet.asked).not.toBeNull()
  expect(at('[data-corner]')).toBeNull()
})
test('a sheet only warmed, or a notice nobody asked for, says nothing', async () => {
  await shown({})
  void latched(lazy()).ask(true)
  void latched(lazy(), true).ask()
  await settled()
  expect(at('[data-corner]')).toBeNull()
})
test('where Retry failed with the site in reach it is Reload, which waits for what is owed to the disk', async () => {
  const owed = [false, false, true]
  const settle = vi.fn(() => Promise.resolve(owed.shift() ?? true))
  watch(settle)
  inReach = true
  await shown({ part: held(lazy()) })
  button('[data-part]').click()
  await vi.waitFor(async () => {
    await settled()
    expect(button('[data-part]').textContent).toBe('Reload')
  })
  expect(at('[data-corner]')).toBeNull()
  let editing = true
  stops.push(reloading.holds(() => editing))
  button('[data-part]').click()
  await settled()
  expect(settle).not.toHaveBeenCalled()
  editing = false
  await settled()
  expect(settle).toHaveBeenCalledTimes(3)
  expect(reload).toHaveBeenCalledOnce()
})
test.each([
  ['behind no door says so in the corner, as Reload', false],
  ['only warmed behind a door says nothing', true],
])('with the site in reach, a piece %s', async (_, warmed) => {
  watch()
  inReach = true
  await shown({})
  const missed = () => {
    const payload = new TypeError('Failed to fetch dynamically imported module')
    window.dispatchEvent(Object.assign(new Event('vite:preloadError'), { payload }))
    return Promise.reject(payload)
  }
  if (warmed) void latched(missed).ask(true)
  else missed().catch(() => undefined)
  await vi.waitFor(async () => {
    await settled()
    expect(reloading.offered).toBe(true)
  })
  expect(at('[data-corner] button')?.textContent).toBe(warmed ? undefined : 'Reload')
})
test('Reload is taken back once the network is gone, for a reload would lose the page', async () => {
  watch()
  inReach = true
  await shown({ part: held(lazy()) })
  button('[data-part]').click()
  await vi.waitFor(async () => {
    await settled()
    expect(button('[data-part]').textContent).toBe('Reload')
  })
  window.dispatchEvent(new Event('offline'))
  flushSync()
  expect(button('[data-part]').textContent).toBe('Retry')
})
