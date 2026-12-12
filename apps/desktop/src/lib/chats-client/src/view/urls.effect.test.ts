import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Who } from '@orden/chats'
import type { Chats } from '../shapes'
import { computed, root, watch } from '../../../../../test/effects/runes.svelte'
import { elapse } from '../../../../../test/effects/settle'

const given = vi.hoisted(() => [] as { name: string; key: string; take: () => Promise<Blob> }[])
vi.mock('../../../downloads/src/api', () => ({
  giveOut: (name: string, take: () => Promise<Blob>, _from: unknown, key: string) => {
    given.push({ name, key, take })
    return Promise.resolve(name)
  },
}))
const { useStore } = await import('./source.svelte')
const { fileUrl, saveFile } = await import('./urls.svelte')
type Ask = (chat: string, hash: string) => Promise<string | null>
const storeOf = (me: Who | null, ask: Ask) => ({ me, fileUrl: ask }) as unknown as Chats
const use = (ask: Ask) => useStore(storeOf('user:a', ask))
function outage() {
  const state = { up: false }
  const ask = vi.fn<Ask>(() => Promise.resolve(state.up ? 'blob:ok' : null))
  use(ask)
  return state
}
function row(chat: string, hash: string): { shown: () => string | null; close: () => void } {
  let shown: string | null = null
  const close = root(() => {
    const url = computed(() => fileUrl(chat, hash))
    watch(() => {
      shown = url()
    })
  })
  flushSync()
  return { shown: () => shown, close }
}
const wait = (ms: number) => elapse(ms)
beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})
test('a file whose fetch failed is asked again while its row draws it, and kept once it lands', async () => {
  const ask = vi.fn<Ask>().mockResolvedValueOnce(null).mockResolvedValue('blob:ok')
  use(ask)
  const view = row('c1', 'h1')
  await wait(0)
  expect(view.shown()).toBeNull()
  await wait(60_000)
  expect(view.shown()).toBe('blob:ok')
  expect(ask).toHaveBeenCalledTimes(2)
  await wait(30 * 60_000)
  expect(ask).toHaveBeenCalledTimes(2)
  view.close()
})
test('a rejected fetch is asked again too', async () => {
  const ask = vi.fn<Ask>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('blob:ok')
  use(ask)
  const view = row('c1', 'h2')
  await wait(60_000)
  expect(view.shown()).toBe('blob:ok')
  view.close()
})
test('a file no row draws any more is not asked again', async () => {
  const ask = vi.fn<Ask>().mockResolvedValue(null)
  use(ask)
  const view = row('c1', 'h3')
  await wait(0)
  view.close()
  await wait(60 * 60_000)
  expect(ask).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
})
test('a file that never lands is asked with growing waits, then every five minutes while drawn', async () => {
  const ask = vi.fn<Ask>().mockResolvedValue(null)
  use(ask)
  const view = row('c1', 'h4')
  await wait(10 * 60_000)
  const early = ask.mock.calls.length
  expect(early).toBeGreaterThan(2)
  expect(early).toBeLessThan(12)
  await wait(60 * 60_000)
  expect(ask.mock.calls.length - early).toBeGreaterThanOrEqual(11)
  expect(ask.mock.calls.length - early).toBeLessThanOrEqual(13)
  view.close()
})
test('a server down for six minutes: the picture comes back, and a reopened chat draws it', async () => {
  const server = outage()
  const first = row('c1', 'h9')
  await wait(6 * 60_000)
  server.up = true
  await wait(6 * 60_000)
  expect(first.shown()).toBe('blob:ok')
  first.close()
  const again = row('c1', 'h9')
  expect(again.shown()).toBe('blob:ok')
  again.close()
})
test('a chat closed during an outage and opened after it asks again', async () => {
  const server = outage()
  const first = row('c1', 'h10')
  await wait(30 * 60_000)
  first.close()
  server.up = true
  await wait(60 * 60_000)
  const again = row('c1', 'h10')
  await wait(0)
  expect(again.shown()).toBe('blob:ok')
  again.close()
})
test('online before the network works does not end the retries', async () => {
  const server = outage()
  const view = row('c1', 'h11')
  await wait(30 * 60_000)
  window.dispatchEvent(new Event('online'))
  await wait(0)
  server.up = true
  await wait(10_000)
  expect(view.shown()).toBe('blob:ok')
  view.close()
})
test('coming back online asks at once', async () => {
  const ask = vi.fn<Ask>().mockResolvedValueOnce(null).mockResolvedValue('blob:ok')
  use(ask)
  const view = row('c1', 'h5')
  await wait(0)
  window.dispatchEvent(new Event('online'))
  await wait(0)
  expect(view.shown()).toBe('blob:ok')
  view.close()
})
test('online while an ask is on its way starts no second chain (review of #990, M1)', async () => {
  let open = 0
  let most = 0
  const ask = vi.fn<Ask>(() => {
    most = Math.max(most, ++open)
    return new Promise<string | null>((resolve) =>
      setTimeout(() => {
        open--
        resolve(null)
      }, 1000),
    )
  })
  use(ask)
  const view = row('c1', 'h6')
  let flaps = 0
  for (let second = 0; second < 30 * 60; second++) {
    if (flaps < 5 && open > 0) {
      window.dispatchEvent(new Event('online'))
      flaps++
    }
    await wait(1000)
    expect(vi.getTimerCount()).toBeLessThanOrEqual(2)
  }
  expect(flaps).toBe(5)
  expect(most).toBe(1)
  expect(ask.mock.calls.length).toBeLessThanOrEqual(8 + 5 + 7)
  view.close()
})
test('another account starts from nothing, and the last one asks no more', async () => {
  const before = vi.fn<Ask>().mockResolvedValue('blob:a')
  const failing = vi.fn<Ask>().mockResolvedValue(null)
  useStore(storeOf('user:a', (chat, hash) => (hash === 'h7' ? before(chat, hash) : failing(chat, hash))))
  const seen = row('c1', 'h7')
  const missing = row('c1', 'h8')
  await wait(0)
  expect(seen.shown()).toBe('blob:a')
  const after = vi.fn<Ask>().mockResolvedValue('blob:b')
  useStore(storeOf('user:b', after))
  flushSync()
  expect(seen.shown()).toBeNull()
  await wait(0)
  expect(seen.shown()).toBe('blob:b')
  await wait(60 * 60_000)
  expect(before).toHaveBeenCalledTimes(1)
  expect(failing).toHaveBeenCalledTimes(1)
  seen.close()
  missing.close()
})
test('letting one file go redraws only the rows of that file (review of #990, L3)', async () => {
  const ask = vi.fn<Ask>((_chat, hash) => Promise.resolve(hash === 'h13' ? 'blob:ok' : null))
  use(ask)
  let reads = 0
  const close = root(() => {
    watch(() => {
      reads++
      fileUrl('c1', 'h13')
    })
  })
  const failing = row('c1', 'h12')
  flushSync()
  await wait(0)
  const settled = reads
  await wait(10 * 60_000)
  expect(ask.mock.calls.length).toBeGreaterThan(3)
  expect(reads).toBe(settled)
  failing.close()
  close()
})
test('signing out and back in as the same reader asks again: the last addresses were let go (review of #990, M1)', async () => {
  let n = 0
  const ask = vi.fn<Ask>(() => Promise.resolve(`blob:${++n}`))
  const fake = { me: 'user:a' as Who | null, fileEpoch: 0, fileUrl: ask }
  useStore(fake as unknown as Chats)
  const before = row('c1', 'h14')
  await wait(0)
  expect(before.shown()).toBe('blob:1')
  before.close()
  fake.me = null
  fake.fileEpoch++
  fake.me = 'user:a'
  const after = row('c1', 'h14')
  await wait(0)
  expect(after.shown()).toBe('blob:2')
  expect(ask).toHaveBeenCalledTimes(2)
  after.close()
})
test("a chat file saved on the desktop is handed out from the store's own bytes, keyed by its chat and hash (lxorb/orden-issues#2205)", async () => {
  given.length = 0
  const bytes = new Blob(['chat file'])
  useStore({
    me: 'user:a',
    fileBlob: (_chat: string, hash: string) => Promise.resolve(hash === 'h1' ? bytes : null),
  } as unknown as Chats)
  const link = document.createElement('a')
  const clicked = (hash: string) => {
    const event = new MouseEvent('click', { cancelable: true })
    link.addEventListener('click', (heard) => saveFile(heard, 'c1', { name: 'Notes.txt', hash }), { once: true })
    link.dispatchEvent(event)
    return event.defaultPrevented
  }
  expect([clicked('h1'), clicked('gone')]).toEqual([true, true])
  expect(given.map(({ name, key }) => [name, key])).toEqual([
    ['Notes.txt', 'c1/h1'],
    ['Notes.txt', 'c1/gone'],
  ])
  expect(await given[0]?.take()).toBe(bytes)
  await expect(given[1]?.take()).rejects.toThrow('Notes.txt did not come')
})
