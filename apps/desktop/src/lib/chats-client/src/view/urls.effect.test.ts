import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Who } from '@orden/chats'
import { computed, root, watch } from '../../../../../test/effects/runes.svelte'
import { elapse as wait } from '../../../../../test/effects/settle'

const given = vi.hoisted(() => [] as { name: string; key: string; take: () => Promise<Blob> }[])
vi.mock('../../../downloads/src/api', () => ({
  giveOut: (name: string, take: () => Promise<Blob>, _from: unknown, key: string) => {
    given.push({ name, key, take })
    return Promise.resolve(name)
  },
}))
const { storeOn } = await import('../store.svelte')
const { useStore } = await import('./source.svelte')
const { fileUrl, saveFile } = await import('./urls.svelte')
type Ask = (chat: string, hash: string) => Promise<Blob | null>
const named = (name: string) => new File(['x'], name)
function use(ask: Ask, me: Who = 'user:a') {
  const store = storeOn({ server: { fileOf: ask }, me: () => me } as never)
  useStore(store)
  return store.files
}
function row(hash: string): { shown: () => string | null; close: () => void } {
  let shown: string | null = null
  const close = root(() => {
    const url = computed(() => fileUrl('c1', hash))
    watch(() => {
      shown = url()
    })
  })
  flushSync()
  return { shown: () => shown, close }
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
  vi.spyOn(URL, 'createObjectURL').mockImplementation((file) => `blob:${(file as File).name}`)
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})
test('a file whose fetch failed is asked again while its row draws it, and kept once it lands', async () => {
  const ask = vi.fn<Ask>().mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('offline'))
  ask.mockResolvedValue(named('ok'))
  use(ask)
  const view = row('h1')
  await wait(0)
  expect(view.shown()).toBeNull()
  await wait(30 * 60_000)
  view.close()
  const again = row('h1')
  expect(again.shown()).toBe('blob:ok')
  expect(ask).toHaveBeenCalledTimes(3)
  again.close()
})
test('a file no row draws is not asked, until one draws it again', async () => {
  const ask = vi.fn<Ask>().mockResolvedValueOnce(null).mockResolvedValue(named('ok'))
  use(ask)
  const view = row('h1')
  await wait(0)
  view.close()
  await wait(60 * 60_000)
  expect([ask.mock.calls.length, vi.getTimerCount()]).toEqual([1, 0])
  const again = row('h1')
  await wait(0)
  expect(again.shown()).toBe('blob:ok')
  again.close()
})
test('a file that never lands is asked with growing waits, then every five minutes while drawn', async () => {
  const ask = vi.fn<Ask>().mockResolvedValue(null)
  use(ask)
  const view = row('h1')
  await wait(10 * 60_000)
  const early = ask.mock.calls.length
  expect(early).toBeGreaterThan(2)
  expect(early).toBeLessThan(12)
  await wait(60 * 60_000)
  expect(ask.mock.calls.length - early).toBeGreaterThanOrEqual(11)
  expect(ask.mock.calls.length - early).toBeLessThanOrEqual(13)
  view.close()
})
test('coming back online asks at once, one ask at a time, and goes on asking when the network is not there yet', async () => {
  let up = false
  let open = 0
  let most = 0
  const ask = vi.fn<Ask>(() => {
    most = Math.max(most, ++open)
    return new Promise((resolve) => setTimeout(() => resolve((open--, up) ? named('ok') : null), 1000))
  })
  use(ask)
  const view = row('h1')
  await wait(30 * 60_000)
  const before = ask.mock.calls.length
  for (let flap = 0; flap < 5; flap++) window.dispatchEvent(new Event('online'))
  expect([ask.mock.calls.length, most]).toEqual([before + 1, 1])
  up = true
  await wait(10_000)
  expect(view.shown()).toBe('blob:ok')
  view.close()
})
test('another account starts from nothing, and the last one asks no more', async () => {
  const before = vi.fn<Ask>((_chat, hash) => Promise.resolve(hash === 'h1' ? named('a') : null))
  use(before)
  const rows = [row('h1'), row('h2')]
  await wait(0)
  expect(rows.map((one) => one.shown())).toEqual(['blob:a', null])
  use(vi.fn<Ask>().mockResolvedValue(named('b')), 'user:b')
  flushSync()
  expect(rows[0]?.shown()).toBeNull()
  await wait(60 * 60_000)
  expect(rows.map((one) => one.shown())).toEqual(['blob:b', 'blob:b'])
  expect(before).toHaveBeenCalledTimes(2)
  for (const one of rows) one.close()
})
test('signing out and back in as the same reader asks again: the last addresses were let go', async () => {
  const ask = vi.fn<Ask>().mockResolvedValueOnce(named('1')).mockResolvedValue(named('2'))
  const files = use(ask)
  const view = row('h1')
  await wait(0)
  expect(view.shown()).toBe('blob:1')
  files.forget(true)
  flushSync()
  expect(view.shown()).toBeNull()
  await wait(0)
  expect(view.shown()).toBe('blob:2')
  view.close()
})
test("a chat file saved on the desktop is handed out from the store's own bytes, keyed by its chat and hash (lxorb/orden-issues#2205)", async () => {
  const bytes = new Blob(['chat file'])
  use((_chat, hash) => Promise.resolve(hash === 'h1' ? bytes : null))
  for (const hash of ['h1', 'gone']) {
    const event = new MouseEvent('click', { cancelable: true })
    saveFile(event, 'c1', { name: 'Notes.txt', hash })
    expect(event.defaultPrevented).toBe(true)
  }
  expect(given.map(({ name, key }) => [name, key])).toEqual([
    ['Notes.txt', 'c1/h1'],
    ['Notes.txt', 'c1/gone'],
  ])
  expect(await given[0]?.take()).toBe(bytes)
  await expect(given[1]?.take()).rejects.toThrow('Notes.txt did not come')
})
