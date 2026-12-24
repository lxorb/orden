import { type Component, flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { held, latched, reloading } from '../../src/lib/ui-kit/src/api'
import Part from './Part.svelte'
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
      : Promise.resolve({ default: Part }),
  )
const there = () => Promise.resolve(Part)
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
async function offersReload(settle?: () => Promise<boolean>) {
  watch(settle)
  inReach = true
  await shown({ part: held(lazy()) })
  button('[data-part]').click()
  await vi.waitFor(async () => {
    await settled()
    expect(button('[data-part]').textContent).toBe('Reload')
  })
}
test('a part that did not load says so in its place, and a Retry that works brings every part', async () => {
  await shown({ part: held(lazy()), mark: held(lazy()) })
  expect(host.querySelectorAll('[role=alert]')).toHaveLength(1)
  button('[data-part]').click()
  await settled()
  expect(button('[data-part]').textContent).toBe('Retry')
  offline = false
  button('[data-part]').click()
  await settled()
  expect(at('[role=alert]')).toBeNull()
  expect(at('[data-mark]')?.firstElementChild).not.toBeNull()
})
test('the network coming back tries once by itself', async () => {
  watch()
  const load = lazy()
  await shown({ part: held(load) })
  const before = load.mock.calls.length
  offline = false
  window.dispatchEvent(new Event('online'))
  await settled()
  window.dispatchEvent(new Event('online'))
  await settled()
  expect(at('[role=alert]')).toBeNull()
  expect(load).toHaveBeenCalledTimes(before + 1)
})
test('a sheet somebody asked for says so in the corner and Retry answers who asked, one only warmed says nothing', async () => {
  watch()
  await shown({})
  const missed = vi.fn()
  void latched(lazy()).warm().catch(missed)
  await settled()
  expect(missed).toHaveBeenCalledOnce()
  expect(at('[data-corner]')).toBeNull()
  const heard = vi.fn()
  void latched(lazy()).ask().then(heard, heard)
  await settled()
  expect(heard).not.toHaveBeenCalled()
  offline = false
  button('[data-corner]').click()
  await settled()
  expect(heard).toHaveBeenCalledExactlyOnceWith(Part)
  expect(at('[data-corner]')).toBeNull()
})
test('Reload waits for what is owed to the disk and for whoever is still editing', async () => {
  const owed = [false, true]
  const settle = vi.fn(() => Promise.resolve(owed.shift() ?? true))
  await offersReload(settle)
  let editing = true
  stops.push(reloading.holds(() => editing))
  button('[data-part]').click()
  await settled()
  expect(settle).not.toHaveBeenCalled()
  editing = false
  await settled()
  expect(settle).toHaveBeenCalledTimes(2)
  expect(reload).toHaveBeenCalledOnce()
})
test('Reload is taken back once the network is gone, for a reload would lose the page', async () => {
  await offersReload()
  window.dispatchEvent(new Event('offline'))
  flushSync()
  expect(button('[data-part]').textContent).toBe('Retry')
})
