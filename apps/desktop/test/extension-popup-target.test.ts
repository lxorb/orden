import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createContext, runInContext } from 'node:vm'
import { expect, test } from 'vitest'

const script = readFileSync(
  join(import.meta.dirname, '../src-tauri/crates/extensions/src/extensions/popup_target.js'),
  'utf8',
)
const ORIGIN = 'chrome-extension://ddkjiahejlhfcafbddmgiahcphecmpfh'
type Tab = Record<string, unknown> & { id: number; windowId: number }
const page: Tab = { id: 11, windowId: 10, active: true }
const other: Tab = { id: 21, windowId: 20, active: true }
const own: Tab = { id: 31, windowId: 30, active: true }
interface Setup {
  over?: number
  want?: string
  granted?: string[]
  manifest?: string[]
  at?: string
  top?: boolean
}
function popup({ over, want = '', granted = [], manifest = [], at = ORIGIN, top = true }: Setup) {
  const closed: string[] = []
  const removed: unknown[] = []
  const gone = (what: unknown) => Promise.resolve(void removed.push(what))
  const chrome = {
    tabs: {
      query: (info: Record<string, unknown>) =>
        Promise.resolve([other, page, own].filter((one) => Object.entries(info).every(([key, to]) => one[key] === to))),
      getCurrent: () => Promise.resolve(own),
      remove: gone,
    },
    windows: {
      WINDOW_ID_NONE: -1,
      WINDOW_ID_CURRENT: -2,
      get: (id: number) => Promise.resolve({ id }),
      getCurrent: () => Promise.resolve({ id: own.windowId }),
      remove: (id: number) => gone(['window', id]),
    },
    permissions: {
      contains: ({ permissions = [], origins = [] }: { permissions?: string[]; origins?: string[] }) =>
        Promise.resolve([...permissions, ...origins].every((one) => granted.includes(one))),
    },
    runtime: { getManifest: () => ({ permissions: manifest }) },
  }
  const world: Record<string, unknown> = {
    chrome,
    location: { origin: at },
    URL,
    Promise,
    __ordenPopupCloses: () => closed.push('the panel'),
    close: () => closed.push('the real close'),
  }
  Object.assign(world, { globalThis: world, window: world, top: top ? world : {} })
  const source = script
    .replaceAll('ORDEN_CLOSES', JSON.stringify('__ordenPopupCloses'))
    .replaceAll('ORDEN_ORIGIN', JSON.stringify(ORIGIN))
    .replaceAll('ORDEN_WINDOW', JSON.stringify(over ?? null))
    .replaceAll('ORDEN_WANTED', JSON.stringify(want))
  runInContext(source, createContext(world))
  const { tabs, windows } = world.chrome as typeof chrome
  return { tabs, windows, close: world.close as () => void, world, closed, removed }
}

test('a popup over a tab Chromium has gets that tab, found by its window', async () => {
  const { tabs, windows } = popup({ over: 10 })
  expect(await tabs.query({ active: true, currentWindow: true })).toEqual([page])
  expect(await tabs.query({ active: true, lastFocusedWindow: true })).toEqual([page])
  expect(await windows.getCurrent()).toEqual({ id: 10 })
  expect(await tabs.query({})).toEqual([other, page, own])
})
test.each<[string, Setup, boolean]>([
  ['no permission', {}, false],
  ['another site', { granted: ['https://other.example/*'] }, false],
  ['the tabs permission', { granted: ['tabs'] }, true],
  ['the site itself', { granted: ['https://site.example/*'] }, true],
  ['activeTab, as the person pressed the button', { manifest: ['activeTab'] }, true],
])('a popup over a page Chromium names no tab for, with %s, is told its address: %s', async (_, setup, told) => {
  const want = 'https://site.example:8443/a?b=1'
  const [seen, ...more] = await popup({ want, ...setup }).tabs.query({ active: true, currentWindow: true })
  expect(more).toEqual([])
  expect(seen?.url).toBe(told ? want : undefined)
  expect(seen).not.toHaveProperty('id')
})
test('and a query that page does not fit finds nothing', async () => {
  const { tabs } = popup({ want: 'https://site.example/a', granted: ['tabs'] })
  const found = async (info: Record<string, unknown>) => (await tabs.query({ currentWindow: true, ...info })).length
  for (const info of [{ active: false }, { url: 'https://else.example/*' }, { status: 'loading' }, { pinned: true }])
    expect(await found(info), JSON.stringify(info)).toBe(0)
  expect(await found({ url: ['https://else.example/*', '*://site.example/*'], windowType: 'normal' })).toBe(1)
})
test('its own close, and removing its own tab or window, take its panel along and nothing else', async () => {
  const { tabs, windows, close, closed, removed } = popup({ over: 10 })
  close()
  await tabs.remove([21, 31])
  await windows.remove(30)
  expect(closed).toEqual(['the panel', 'the panel', 'the panel'])
  await windows.remove(20)
  expect(removed).toEqual([[21], ['window', 20]])
})
test('no frame in it, nor a page of another origin, can close its panel or reach what does', () => {
  for (const setup of [{ top: false }, { at: 'https://ads.example', top: false }, { at: 'https://else.example' }]) {
    const { close, closed, world } = popup({ over: 10, ...setup })
    expect(world.__ordenPopupCloses).toBeUndefined()
    close()
    expect(closed).toEqual(['the real close'])
  }
  expect(popup({ over: 10 }).world.__ordenPopupCloses).toBeUndefined()
})
