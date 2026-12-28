import { beforeEach, expect, test, vi } from 'vitest'

const unfilled: string[] = []
const muted: { tab: string; muted: boolean }[] = []
vi.mock('../../platform/src/tauri', () => ({
  invoke: (command: string, args: Record<string, unknown>) => {
    if (command === 'web_mute') muted.push({ tab: String(args.tab), muted: args.muted === true })
    if (command === 'web_unfill') unfilled.push(String(args.tab))
    return Promise.resolve(undefined)
  },
}))
const { heard, listening } = await import('./heard')
const { Page } = await import('./pages.svelte')
const sites = await import('./sites')
function on(url: string) {
  const page = new Page()
  page.url = url
  return page
}
beforeEach(() => {
  muted.length = 0
  localStorage.clear()
  sites.reread()
})
test('what a page is told lands on the page it names, and on no other', async () => {
  const told = new Map<string, (said: never) => void>()
  const page = on('https://example.com/')
  const hear = (wire: string, then: (said: never) => void) => {
    told.set(wire, then)
    return Promise.resolve(() => undefined)
  }
  await listening(
    hear,
    (tab) => (tab === 'a' ? page : undefined),
    () => undefined,
    () => undefined,
  )
  const tell = (wire: string, said: unknown) => told.get(wire)?.(said as never)
  tell('orden://web-found', { tab: 'b', count: 9, at: 1 })
  tell('orden://web-found', { tab: 'a', count: 4, at: 2 })
  expect([page.find.count, page.find.at]).toEqual([4, 2])
  tell('orden://web-unplayable', { tab: 'b' })
  expect(page.unplayable).toBe(false)
  tell('orden://web-unplayable', { tab: 'a' })
  expect(page.unplayable).toBe(true)
})
test('a page playing puts the speaker on its tab, and falling quiet takes it off', () => {
  const page = on('https://example.com/')
  heard(page, { tab: 'a', said: 'sound', playing: true })
  expect(page.playing).toBe(true)
  heard(page, { tab: 'a', said: 'sound', playing: false })
  expect(page.playing).toBe(false)
})
test('a muted site is muted the moment it plays', async () => {
  sites.setMuted('example.com', true)
  const page = on('https://www.example.com/watch')
  page.muted = true
  heard(page, { tab: 'a', said: 'sound', playing: true })
  await vi.waitFor(() => expect(muted).toEqual([{ tab: 'a', muted: true }]))
})
test('a site nobody muted is heard, whatever the tab was told before', async () => {
  const page = on('https://other.example/')
  page.muted = true
  heard(page, { tab: 'a', said: 'sound', playing: true })
  await vi.waitFor(() => expect(muted).toEqual([{ tab: 'a', muted: false }]))
})
test('a page holding the screen says so on its tab, and one that asks out of sight is sent back', async () => {
  const page = on('https://example.com/')
  heard(page, { tab: 'a', said: 'fill', on: true })
  expect(page.filling).toBe(false)
  await vi.waitFor(() => expect(unfilled).toEqual(['a']))
  page.place = { ...page.place, stand: 'in' }
  heard(page, { tab: 'a', said: 'fill', on: true })
  expect(page.filling).toBe(true)
  heard(page, { tab: 'a', said: 'fill', on: false })
  expect(page.filling).toBe(false)
  expect(unfilled).toEqual(['a'])
})
test('a zoom made inside the page is the size the site is kept at', () => {
  const page = on('https://example.com/')
  heard(page, { tab: 'a', said: 'zoom', factor: 1.25 })
  expect(page.zoom).toBe(1.25)
  expect(sites.zoomOf('example.com')).toBe(1.25)
})
test('a zoom the page asked for steps the tab a rung and keeps it for the site', async () => {
  const page = on('https://example.com/')
  heard(page, { tab: 'a', said: 'step', step: 'in' })
  await vi.waitFor(() => expect(page.zoom).toBe(1.1))
  expect(sites.zoomOf('example.com')).toBe(1.1)
  heard(page, { tab: 'a', said: 'step', step: 'out' })
  await vi.waitFor(() => expect(page.zoom).toBe(1))
})
test('a page that did not arrive is said', () => {
  const page = on('https://no-such-host.invalid/')
  const failed: [string, unknown][] = []
  const fail = (tab: string, not: unknown) => void failed.push([tab, not])
  const arrived = { tab: 'a', said: 'arrived', url: 'https://no-such-host.invalid/' } as const
  heard(page, { ...arrived, failure: 'other' }, undefined, undefined, fail)
  expect(failed).toEqual([['a', { url: 'https://no-such-host.invalid/', failure: 'other' }]])
})
test('an upgrade that falls back to http is never said to have failed', () => {
  const page = on('https://example.com')
  page.upgrade = { tried: 'https://example.com', fallback: 'http://example.com' }
  const went: string[] = []
  const failed: string[] = []
  heard(
    page,
    {
      tab: 'a',
      said: 'arrived',
      url: 'https://example.com/',
      failure: 'unreachable',
    },
    (_, url) => void went.push(url),
    undefined,
    (tab) => void failed.push(tab),
  )
  expect(went).toEqual(['http://example.com'])
  expect(failed).toEqual([])
  heard(
    page,
    {
      tab: 'a',
      said: 'arrived',
      url: 'http://example.com/',
      failure: 'unreachable',
    },
    (_, url) => void went.push(url),
    undefined,
    (tab) => void failed.push(tab),
  )
  expect(failed).toEqual(['a'])
})
test('an upgrade nothing answered goes to plain http, once', () => {
  const page = on('https://example.com')
  page.upgrade = { tried: 'https://example.com', fallback: 'http://example.com' }
  const went: [string, string][] = []
  const go = (tab: string, url: string) => void went.push([tab, url])
  heard(
    page,
    {
      tab: 'a',
      said: 'arrived',
      url: 'https://svelte.dev/',
      failure: 'unreachable',
    },
    go,
  )
  expect(went).toEqual([])
  expect(page.upgrade).not.toBeNull()
  heard(
    page,
    {
      tab: 'a',
      said: 'arrived',
      url: 'https://example.com/',
      failure: 'unreachable',
    },
    go,
  )
  expect(went).toEqual([['a', 'http://example.com']])
  expect(page.upgrade).toBeNull()
  heard(
    page,
    {
      tab: 'a',
      said: 'arrived',
      url: 'https://example.com/',
      failure: 'unreachable',
    },
    go,
  )
  expect(went).toHaveLength(1)
})
test('a wrong certificate settles an upgrade where it is', () => {
  const page = on('https://example.com')
  page.upgrade = { tried: 'https://example.com', fallback: 'http://example.com' }
  const went: string[] = []
  const arrived = { tab: 'a', said: 'arrived', url: 'https://example.com/' } as const
  heard(page, { ...arrived, failure: 'certificate' }, (_, url) => went.push(url))
  expect(went).toEqual([])
  expect(page.upgrade).toBeNull()
})
