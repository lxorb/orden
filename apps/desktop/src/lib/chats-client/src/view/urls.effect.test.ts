import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Who } from '@orden/chats'
import { fileNameOf } from '@orden/chats/file-name'
import { computed, root, watch } from '../../../../../test/effects/runes.svelte'
import { elapse as wait } from '../../../../../test/effects/settle'

const given = vi.hoisted(() => [] as { name: string; key: string; take: () => Promise<Blob> }[])
vi.mock('../../../downloads/src/api', () => ({
  giveOut: (name: string, take: () => Promise<Blob>, _from: unknown, key: string) => {
    given.push({ name, key, take })
    return Promise.resolve(name)
  },
}))
vi.stubGlobal('devicePixelRatio', 2)
const { storeOn } = await (await import('../api')).chatStore()
const { useStore } = await import('./source.svelte')
const { fileUrl, saveFile } = await import('./urls.svelte')
const Picture = (await import('./Picture.svelte')).default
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
test('a file whose fetch failed is asked again while its row draws it, and kept while one row takes the place of another', async () => {
  const ask = vi.fn<Ask>().mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('offline'))
  ask.mockResolvedValue(named('ok'))
  use(ask)
  const view = row('h1')
  await wait(0)
  expect(view.shown()).toBeNull()
  await wait(30 * 60_000)
  const again = row('h1')
  view.close()
  await wait(0)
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
test('a file no row draws any more is let go and asked for again by the next row, but for one the browser may not have kept (lxorb/orden-issues#3244)', async () => {
  const revoked = vi.spyOn(URL, 'revokeObjectURL')
  const film = new File([new Uint8Array(3 * 1024 * 1024)], 'film')
  const ask = vi.fn<Ask>((_chat, hash) => Promise.resolve(hash === 'h1' ? named('ok') : film))
  use(ask)
  const rows = [row('h1'), row('h1'), row('h2')]
  await wait(0)
  expect(rows.map((one) => one.shown())).toEqual(['blob:ok', 'blob:ok', 'blob:film'])
  rows[0]?.close()
  await wait(0)
  expect(revoked).not.toHaveBeenCalled()
  for (const one of rows.slice(1)) one.close()
  await wait(0)
  expect(revoked.mock.calls).toEqual([['blob:ok']])
  const again = [row('h1'), row('h2')]
  await wait(0)
  expect(again.map((one) => one.shown())).toEqual(['blob:ok', 'blob:film'])
  expect(ask.mock.calls.map(([, hash]) => hash)).toEqual(['h1', 'h2', 'h1'])
  for (const one of again) one.close()
})
test('a file on its way is asked for once, however often its row comes and goes, and rests by its size when it lands (lxorb/orden-issues#3244)', async () => {
  const land: Record<string, (blob: Blob) => void> = {}
  const ask = vi.fn<Ask>((_chat, hash) => new Promise((done) => (land[hash] = done)))
  use(ask)
  const passed = async () => {
    for (const hash of ['film', 'photo']) row(hash).close()
    await wait(0)
  }
  for (let pass = 0; pass < 5; pass++) await passed()
  expect(ask).toHaveBeenCalledTimes(2)
  land.film?.(new File([new Uint8Array(3 * 1024 * 1024)], 'film'))
  land.photo?.(named('photo'))
  await wait(0)
  await passed()
  expect(ask.mock.calls.map(([, hash]) => hash)).toEqual(['film', 'photo', 'photo'])
})
test('a file only read holds nothing (lxorb/orden-issues#3244)', async () => {
  const ask = vi.fn<Ask>().mockResolvedValue(named('ok'))
  const files = use(ask)
  for (let read = 1; read <= 2; read++) {
    expect(await files.blob('c1', 'h1')).not.toBeNull()
    expect(ask).toHaveBeenCalledTimes(read)
  }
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
test("a reader who just signed in keeps their own addresses, and the last one's are let go", async () => {
  let me: Who = 'user:a'
  const cache = () => new Promise(() => undefined)
  const store = storeOn({ server: { fileOf: () => Promise.resolve(named(me)) }, me: () => me, cache } as never)
  useStore(store)
  const theirs = row('h1')
  await wait(0)
  me = 'user:b'
  const mine = row('h1')
  await wait(0)
  expect([theirs.shown(), mine.shown()]).toEqual(['blob:user:a', 'blob:user:b'])
  const revoked = vi.spyOn(URL, 'revokeObjectURL')
  void store.start('user:b')
  expect(revoked.mock.calls).toEqual([['blob:user:a']])
  for (const one of [theirs, mine]) one.close()
})
test('a picture whose preview has too few pixels for the screen is drawn whole once it rests in sight, and the preview stays until then (lxorb/orden-issues#3484)', async () => {
  let seen: ((entries: { isIntersecting: boolean }[]) => void) | undefined
  vi.stubGlobal('IntersectionObserver', function (told: typeof seen) {
    seen = told
    return { observe: () => undefined, disconnect: () => (seen = undefined) }
  })
  const sized = (name: 'naturalWidth' | 'naturalHeight' | 'clientWidth' | 'clientHeight', now: number) =>
    vi.spyOn(HTMLImageElement.prototype, name, 'get').mockReturnValue(now)
  const drawn = sized('naturalWidth', 1200)
  sized('naturalHeight', 675)
  sized('clientWidth', 480)
  sized('clientHeight', 270)
  let land: (whole: Blob) => void = () => undefined
  const whole = () => new Promise<Blob>((done) => (land = done))
  const ask = vi.fn<Ask>((_chat, hash) => (hash === 'small' ? Promise.resolve(named('small')) : whole()))
  use(ask)
  const asked = () => ask.mock.calls.map(([, hash]) => hash)
  const file = { hash: 'whole', preview: 'small', name: fileNameOf('a'), size: 1, type: 'image/webp' }
  const given = vi.fn(() => ({ ...file, width: 1920, height: 1080 }))
  const target = document.body.appendChild(document.createElement('div'))
  const shows = () =>
    mount(Picture, { target, props: Object.defineProperty({ chat: 'c1', file }, 'file', { get: given }) })
  const image = () => target.querySelector('img')
  const loads = async () => {
    image()?.dispatchEvent(new Event('load'))
    await wait(0)
  }
  const first = shows()
  await wait(0)
  await loads()
  expect(seen).toBeUndefined()
  drawn.mockReturnValue(480)
  await loads()
  seen?.([{ isIntersecting: true }])
  seen?.([{ isIntersecting: false }])
  await wait(300)
  expect(asked()).toEqual(['small'])
  seen?.([{ isIntersecting: true }])
  await wait(300)
  expect([...asked(), image()?.src]).toEqual(['small', 'whole', 'blob:small'])
  land(named('whole'))
  await wait(0)
  expect(image()?.src).toBe('blob:whole')
  await unmount(first)
  const second = shows()
  await wait(0)
  await loads()
  seen?.([{ isIntersecting: true }])
  await wait(300)
  expect(asked().slice(2)).toEqual(['small', 'whole'])
  await unmount(second)
  given.mockClear()
  land(named('whole'))
  await wait(0)
  expect(given).not.toHaveBeenCalled()
  target.remove()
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
