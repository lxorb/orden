import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createContext, runInContext } from 'node:vm'
import { expect, test } from 'vitest'

const script = readFileSync(
  join(import.meta.dirname, '../src-tauri/crates/extensions/src/extensions/popup_target.js'),
  'utf8',
)
const ORIGIN = 'chrome-extension://ddkjiahejlhfcafbddmgiahcphecmpfh'
interface Tab {
  id: number
  windowId: number
  url?: string
  active?: boolean
  [field: string]: unknown
}
interface Setup {
  over: number | null
  want?: string
  tabs?: Tab[]
  self?: Tab
  granted?: string[]
  manifest?: string[]
  at?: string
  top?: boolean
}
function popup({
  over,
  want = '',
  tabs = [],
  self,
  granted = [],
  manifest = [],
  at = `${ORIGIN}/popup.html`,
  top = true,
}: Setup) {
  const closed: string[] = []
  const removed: unknown[] = []
  const queried: unknown[] = []
  const chrome = {
    tabs: {
      query: (info: Record<string, unknown>) => {
        queried.push(info)
        return Promise.resolve(
          tabs.filter((one) => Object.entries(info).every(([key, value]) => one[key as keyof Tab] === value)),
        )
      },
      getCurrent: () => Promise.resolve(self),
      remove: (ids: unknown) => {
        removed.push(ids)
        return Promise.resolve()
      },
    },
    windows: {
      WINDOW_ID_NONE: -1,
      WINDOW_ID_CURRENT: -2,
      get: (id: number) => Promise.resolve({ id }),
      getCurrent: () => Promise.resolve({ id: self?.windowId }),
      remove: (id: unknown) => {
        removed.push(['window', id])
        return Promise.resolve()
      },
    },
    permissions: {
      contains: (asked: { permissions?: string[]; origins?: string[] }) =>
        Promise.resolve([...(asked.permissions ?? []), ...(asked.origins ?? [])].every((one) => granted.includes(one))),
    },
    runtime: { getManifest: () => ({ permissions: manifest }) },
  }
  const place = { origin: at.split('/').slice(0, 3).join('/') }
  const world: Record<string, unknown> = {
    chrome,
    location: place,
    URL,
    Promise,
    __ordenPopupCloses: (said: string) => closed.push(said),
    close: () => closed.push('the real close'),
  }
  world.globalThis = world
  world.window = world
  world.top = top ? world : {}
  createContext(world)
  const source = script
    .replaceAll('ORDEN_CLOSES', JSON.stringify('__ordenPopupCloses'))
    .replaceAll('ORDEN_ORIGIN', JSON.stringify(ORIGIN))
    .replaceAll('ORDEN_WINDOW', JSON.stringify(over))
    .replaceAll('ORDEN_WANTED', JSON.stringify(want))
  runInContext(source, world)
  return { world, chrome: world.chrome as typeof chrome, closed, removed, queried }
}
const page: Tab = { id: 11, windowId: 10, active: true }
const other: Tab = { id: 21, windowId: 20, url: 'https://other.example/', active: true }
const own: Tab = { id: 31, windowId: 30, url: `${ORIGIN}/popup.html`, active: true }

test('a popup over a tab Chromium has gets that tab itself, found by its window and not by its address', async () => {
  const { chrome } = popup({ over: 10, tabs: [other, page, own], self: own })
  expect(await chrome.tabs.query({ active: true, currentWindow: true })).toEqual([page])
  expect(await chrome.tabs.query({ active: true, lastFocusedWindow: true })).toEqual([page])
  expect(await chrome.windows.getCurrent()).toEqual({ id: 10 })
  const called = chrome.tabs.query as unknown as (info: object, done: (value: unknown) => void) => void
  const told = await new Promise((done) => {
    called({ active: true, currentWindow: true }, done)
  })
  expect(told).toEqual([page])
  expect(await chrome.tabs.query({})).toEqual([other, page, own])
})
test('a popup over a page Chromium names no tab for is told it only as far as its permissions let it see', async () => {
  const want = 'https://site.example:8443/a?b=1'
  const blind = popup({ over: null, want })
  const [unseen] = (await blind.chrome.tabs.query({ active: true, currentWindow: true })) as Record<string, unknown>[]
  expect(unseen).not.toHaveProperty('url')
  expect(unseen).not.toHaveProperty('id')
  expect(unseen?.windowId).toBe(-1)
  for (const granted of [['tabs'], ['https://site.example/*']]) {
    const [seen] = (await popup({ over: null, want, granted }).chrome.tabs.query({
      active: true,
      currentWindow: true,
    })) as Record<string, unknown>[]
    expect(seen?.url).toBe(want)
  }
  const [pressed] = (await popup({ over: null, want, manifest: ['activeTab'] }).chrome.tabs.query({
    currentWindow: true,
  })) as Record<string, unknown>[]
  expect(pressed?.url).toBe(want)
})
test('and a query it does not fit finds nothing', async () => {
  const want = 'https://site.example/a'
  const { chrome } = popup({ over: null, want, granted: ['tabs'] })
  const asked = (info: Record<string, unknown>) => chrome.tabs.query({ currentWindow: true, ...info })
  expect(await asked({ active: false })).toEqual([])
  expect(await asked({ url: 'https://elsewhere.example/*' })).toEqual([])
  expect(await asked({ title: 'a page' })).toEqual([])
  expect(await asked({ status: 'loading' })).toEqual([])
  expect(await asked({ windowType: 'popup' })).toEqual([])
  expect(await asked({ pinned: true })).toEqual([])
  expect(await asked({ url: ['https://elsewhere.example/*', '*://site.example/*'] })).toHaveLength(1)
  expect(await asked({ url: '<all_urls>', status: 'complete', windowType: 'normal' })).toHaveLength(1)
  expect(await popup({ over: null, want }).chrome.tabs.query({ currentWindow: true, url: '<all_urls>' })).toEqual([])
})
test('a popup over a page it is told nothing of asks Chromium as it would', async () => {
  const { chrome, queried } = popup({ over: null, tabs: [own], self: own })
  expect(await chrome.tabs.query({ active: true, currentWindow: true })).toEqual([])
  expect(queried).toEqual([{ active: true, currentWindow: true }])
})
test("the popup's own close, and removing its own tab or window, take its panel along and nothing else", async () => {
  const shown = popup({ over: 10, tabs: [page, own], self: own })
  ;(shown.world.close as () => void)()
  expect(shown.closed).toEqual([''])
  await shown.chrome.tabs.remove([21, 31])
  expect(shown.removed).toEqual([[21]])
  expect(shown.closed).toEqual(['', ''])
  await shown.chrome.tabs.remove(21)
  await shown.chrome.windows.remove(30)
  expect(shown.removed).toEqual([[21], 21])
  expect(shown.closed).toEqual(['', '', ''])
  await shown.chrome.windows.remove(20)
  expect(shown.removed).toEqual([[21], 21, ['window', 20]])
})
test('no frame but the popup itself can close its panel, and none of them can reach the close', () => {
  for (const [at, top] of [
    [`${ORIGIN}/frame.html`, false],
    ['https://ads.example/frame', false],
    ['https://elsewhere.example/', true],
  ] as const) {
    const framed = popup({ over: 10, at, top })
    expect(framed.world.__ordenPopupCloses).toBeUndefined()
    ;(framed.world.close as () => void)()
    expect(framed.closed).toEqual(['the real close'])
  }
  const shown = popup({ over: 10 })
  expect(shown.world.__ordenPopupCloses).toBeUndefined()
})
