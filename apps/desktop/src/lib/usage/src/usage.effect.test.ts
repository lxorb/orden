import { dayOf, usageEventOf, type UsageEvent } from '@orden/sync-core'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'

const USAGE = 'orden:usage'
const A_DAY = 24 * 60 * 60 * 1000
beforeEach(() => {
  localStorage.clear()
  vi.resetModules()
  vi.useFakeTimers({ now: new Date(2026, 0, 15, 12) })
})
afterEach(() => {
  vi.useRealTimers()
})
async function aWindow() {
  vi.resetModules()
  const { usageChoice } = await import('./choice.svelte')
  const tally = await import('./tally')
  const queue = await import('./queue')
  const { ApiError } = await import('../../accounts/src/api')
  const enqueue = (events: UsageEvent[]) => usageChoice.change((was) => ({ queue: queue.queued(was.queue, events) }))
  return { usageChoice, ...tally, ...queue, enqueue, ApiError }
}
const asRelease = () =>
  vi.doMock('./queue', () => ({
    release: () => 'unstable' as const,
  }))
const today = () => dayOf(Date.now())
const written = () => elapse(2000)
const kept = () => JSON.parse(localStorage.getItem(USAGE) ?? '{}') as { days?: object; queue?: unknown }
const tellWindows = (key: string) => window.dispatchEvent(new StorageEvent('storage', { key }))
const common = {
  v: 1 as const,
  app: { version: '0.21.1', channel: 'stable' as const },
  system: {
    os: 'linux' as const,
    arch: 'x86_64' as const,
    form: 'desktop' as const,
    engine: 'webkit' as const,
  },
  language: 'en',
  screen: 'large' as const,
  signedIn: false,
}
const ping = (day = today()): UsageEvent => ({ ...common, kind: 'daily', day })
describe('the day’s tally', () => {
  test('counts commands by their stable id and way, and setting values only when they are option names', async () => {
    const { ran, changed } = await aWindow()
    ran('palette.export', 'palette')
    ran('palette.export', 'palette')
    ran('palette.export', 'shortcut')
    ran('space:6f1c0b8e-my-private-space', 'palette')
    changed('general.crashReports', false)
    changed('general.searchEngine', 'duckduckgo')
    changed('general.shell', '/home/anna/bin/fish')
    await written()
    expect(kept().days).toMatchObject({
      [today()]: {
        commands: { 'palette.export': { palette: 2, shortcut: 1 }, space: { palette: 1 } },
        settings: {
          'general.crashReports': { off: 1 },
          'general.searchEngine': { duckduckgo: 1 },
          'general.shell': { other: 1 },
        },
      },
    })
  })
  test('holds what every window counted, and a day one window took to send comes back from none', async () => {
    const one = await aWindow()
    const other = await aWindow()
    const day = today()
    one.ran('print', 'menu')
    other.ran('print', 'menu')
    await written()
    expect(kept().days).toMatchObject({ [day]: { commands: { print: { menu: 2 } } } })
    tellWindows(USAGE)
    vi.setSystemTime(Date.now() + A_DAY)
    one.usageChoice.change(() => ({ days: {} }))
    await written()
    other.ran('print', 'menu')
    await written()
    expect(Object.keys(kept().days ?? {})).toEqual([today()])
  })
})
describe('nothing private is ever sent', () => {
  const PRIVATE = [
    '/home/anna/Notes/Diary.md',
    'C:\\Users\\anna',
    'Diary.md',
    'https://bank.example/login',
    'anna@example.com',
    'my secret search',
    'Dear diary',
  ]
  test('a day fed with paths, addresses and text still sends none of them', async () => {
    const { ran, changed, stepped, spent } = await aWindow()
    ran('print', 'menu')
    for (const one of PRIVATE) {
      ran(one, 'palette')
      ran(`space:${one}`, 'menu')
      changed('general.shell', one)
      changed(one, 'on')
      stepped(one)
      spent('tabs', one)
      spent('features', one)
    }
    await written()
    const text = (localStorage.getItem(USAGE) ?? '').toLowerCase()
    expect(text).toContain('print')
    for (const one of PRIVATE) expect(text).not.toContain(one.toLowerCase())
  })
  test('the shared schema refuses anything outside the allowlist', () => {
    expect(typeof usageEventOf(ping())).toBe('object')
    for (const extra of ['email', 'path', 'url', 'search', 'text', 'name', 'ip', 'userAgent']) {
      expect(typeof usageEventOf({ ...ping(), [extra]: 'x' })).toBe('string')
    }
  })
  test('a device says only buckets and short versions about itself', async () => {
    const { commonOf } = await import('./system')
    const said = commonOf({
      version: '0.22.0-unstable.4+c0ffee1',
      channel: 'unstable',
      native: { platform: 'windows', version: '10.0.26100', arch: 'x86_64' },
      mobile: false,
      agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/131',
      language: 'de-CH',
      width: 2560,
      signedIn: true,
    })
    expect(said).toEqual({
      app: { version: '0.22.0-unstable.4', channel: 'unstable' },
      system: { os: 'windows', osVersion: '10.0', arch: 'x86_64', form: 'desktop', engine: 'webview2' },
      language: 'de-CH',
      screen: 'huge',
      signedIn: true,
    })
    expect(typeof usageEventOf({ v: 1, kind: 'daily', day: today(), ...said })).toBe('object')
  })
})
describe('usage data turned off', () => {
  test('keeps no id, no count and nothing to send, in every window, and stays off after a restart', async () => {
    const here = await aWindow()
    const there = await aWindow()
    const id = here.usageChoice.install()
    expect(id).toMatch(/^[0-9a-f]{32}$/)
    expect((await aWindow()).usageChoice.install()).toBe(id)
    here.enqueue([ping()])
    there.ran('print', 'menu')
    here.usageChoice.setHelping(false)
    tellWindows('orden:usage-help')
    there.ran('print', 'menu')
    there.enqueue([ping()])
    await written()
    expect(localStorage.getItem(USAGE)).toBeNull()
    localStorage.setItem(USAGE, JSON.stringify({ install: id }))
    const { usageChoice } = await aWindow()
    expect(usageChoice.helping).toBe(false)
    usageChoice.setHelping(true)
    expect(usageChoice.install()).not.toBe(id)
  })
})
describe('the queue', () => {
  test('waits while the server cannot take it, drops what it refuses, and keeps what came in meanwhile', async () => {
    const { enqueue, flush, ApiError } = await aWindow()
    const yesterday = ping(dayOf(Date.now() - A_DAY))
    enqueue([yesterday])
    await flush(() => Promise.reject(new TypeError('offline')))
    await flush(() => Promise.reject(new ApiError(503, 'later', null)))
    expect(kept().queue).toEqual([yesterday])
    const sent: unknown[] = []
    await flush((events) => {
      sent.push(...events)
      if (events.some((one) => one.day === today())) return Promise.reject(new TypeError('offline'))
      enqueue([ping()])
      return Promise.reject(new ApiError(400, 'no', null))
    })
    expect(sent).toEqual([yesterday, ping()])
    expect(kept().queue).toEqual([ping()])
  })
  test('holds one event of a kind a day, nothing too old, and never more than its size', async () => {
    const { enqueue, MOST_QUEUED } = await aWindow()
    enqueue([ping(), ping(dayOf(Date.now() - 40 * A_DAY))])
    enqueue([ping()])
    expect(kept().queue).toEqual([ping()])
    expect(MOST_QUEUED).toBe(62)
  })
})
test('a minute counts while the window is in front, though a website in it has the keyboard', async () => {
  let front = true
  const invoke = (command: string) => Promise.resolve(command === 'window_in_front' && front)
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke, metadata: { currentWindow: { label: 'main' } } })
  vi.stubGlobal('__TAURI_OS_PLUGIN_INTERNALS__', { platform: 'linux' })
  vi.spyOn(document, 'hasFocus').mockReturnValue(false)
  vi.resetModules()
  asRelease()
  const { workspace } = await import('../../workspace/src/api')
  const { watchUsage } = await import('../src/api')
  workspace.panel = 'tree'
  const stop = await watchUsage(true)
  await elapse(2 * 60 * 1000 + 5000)
  front = false
  await elapse(5 * 60 * 1000)
  stop()
  vi.doUnmock('./queue')
  vi.unstubAllGlobals()
  expect(kept().days).toMatchObject({ [today()]: { features: { 'panel-tree': 2 } } })
})
describe('which builds send', () => {
  test('only a build made as a release that nothing holds back', async () => {
    const { sendable, release } = await aWindow()
    expect(sendable({ release: 'stable', held: false })).toBe(true)
    expect(sendable({ release: 'unstable', held: false })).toBe(true)
    expect(sendable({ release: 'stable', held: true })).toBe(false)
    expect(sendable({ release: release(), held: false })).toBe(false)
  })
  test('a release posts its day under the channel it was made for, and a test build posts nothing', async () => {
    const posted = vi.fn((_url: string, _init: { body: string }) => Promise.resolve(new Response('{}')))
    vi.stubGlobal('fetch', posted)
    const twoHours = async () => {
      vi.resetModules()
      const { watchUsage } = await import('../src/api')
      const stop = await watchUsage(true)
      await elapse(2 * 60 * 60 * 1000)
      stop()
    }
    await twoHours()
    expect(posted).not.toHaveBeenCalled()
    expect(localStorage.getItem(USAGE)).toBeNull()
    vi.stubGlobal('__ORDEN_RELEASE__', 'unstable')
    localStorage.setItem('orden:channel', 'stable')
    asRelease()
    vi.doMock('./system', async (actual) => {
      const real = await actual<typeof import('./system')>()
      return {
        commonOf: (seen: import('./system').Seen) => real.commonOf({ ...seen, version: '0.22.6-2510' }),
      }
    })
    try {
      await twoHours()
      const events = posted.mock.calls
        .filter(([url]) => url.endsWith('/v1/usage'))
        .flatMap(([, { body }]) => (JSON.parse(body) as { events: UsageEvent[] }).events)
      expect(events.map((one) => one.app.channel)).toEqual(['unstable'])
      expect(kept().queue).toEqual([])
    } finally {
      vi.doUnmock('./system')
      vi.doUnmock('./queue')
      vi.unstubAllGlobals()
    }
  })
})
