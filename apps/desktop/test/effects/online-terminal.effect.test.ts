import { providePort, webPages } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { Arrival } from '../../src/lib/terminal/src/online/arrival.svelte'
import OnlineStatus from '../../src/lib/terminal/src/online/OnlineStatus.svelte'
import { Opener, Pace, whereToOpen } from '../../src/lib/terminal/src/online/opening.svelte'
import { land, pagesOf, reset } from './online-opening-world.svelte'

interface World {
  state: { tabs: { id: string }[]; active: string | null }
  opened: { url: string; ask: string; opener: string | undefined }[]
  closed: string[]
  external: string[]
}
const world = vi.hoisted((): World => ({
  state: { tabs: [{ id: 'terminal' }], active: 'terminal' },
  opened: [],
  closed: [],
  external: [],
}))
vi.mock('../../src/lib/workspace/src/api', async () => {
  const { reactive } = await import('./online-opening-world.svelte')
  return { workspace: reactive(world.state, world.opened, world.closed) }
})
vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  openExternal: (url: string) => {
    world.external.push(url)
    return Promise.resolve()
  },
}))
providePort('web.pages', { ...webPages(), ...pagesOf() })
const SIGN_IN = 'https://claude.ai/oauth/authorize?redirect_uri=http%3A%2F%2Flocalhost%3A54545%2Fcallback&state=s'
const BACK = 'http://localhost:54545/callback?code=c&state=s'
const DEVICE = 'https://github.com/login/device'
const DESKTOP = { pages: true, native: true }
let calledBack: string[]
let offered: string[]
beforeEach(() => {
  for (const list of [world.opened, world.closed, world.external]) list.length = 0
  world.state.active = 'terminal'
  calledBack = []
  offered = []
  reset()
})
const opener = (build = DESKTOP) =>
  new Opener(
    () => 'terminal',
    build,
    (url) => calledBack.push(url),
    (url) => offered.push(url),
  )
test('a machine may only ever open the web, six times a minute, and in front only while it is looked at', () => {
  for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'ms-settings:', 'vscode://x']) {
    expect(whereToOpen(url, DESKTOP)).toBe('none')
    opener().open(url, true, 0)
  }
  expect(world.opened).toEqual([])
  const one = opener()
  one.open(DEVICE, true, 0)
  one.open('https://example.com/', false, 10_000)
  expect(world.opened.map(({ ask }) => ask)).toEqual(['front', 'behind'])
  const pace = new Pace()
  const allowed = Array.from({ length: 9 }, (_, at) => pace.allows(`https://a.b/${at}`, at))
  expect(allowed.filter(Boolean)).toHaveLength(6)
  expect(pace.allows('https://a.b/9', 61_000)).toBe(true)
})
test.each([
  [302, ['tab-1']],
  [0, []],
])('a sign-in comes back to the program that waits for it alone, answered %i closes %j', (status, closes) => {
  const one = opener()
  one.open(SIGN_IN, true, 0)
  for (const url of ['https://claude.ai/oauth/authorize?code=true', 'http://localhost:9999/callback?code=c']) {
    land('tab-1', url)
    flushSync()
  }
  expect(calledBack).toEqual([])
  world.state.active = 'tab-1'
  for (const url of [BACK, `${BACK}#again`]) {
    land('tab-1', url)
    flushSync()
  }
  expect(calledBack).toEqual([BACK])
  one.called(BACK, status)
  expect(world.closed).toEqual(closes)
  expect(world.state.active).toBe(status ? 'terminal' : 'tab-1')
})
test('a build with no pages hands the web on, but no sign-in it could not finish', () => {
  for (const native of [true, false]) {
    const one = opener({ pages: false, native })
    one.open(DEVICE, true, 0)
    one.open(SIGN_IN, true, 10_000)
  }
  expect([world.external, offered, world.opened]).toEqual([[DEVICE], [DEVICE], []])
})
test('the wait says where it is, and a boot that failed offers to try again', () => {
  const arrival = new Arrival()
  onTestFinished(() => arrival.stop())
  arrival.begin()
  const props = {
    get status() {
      return arrival.status
    },
    onretry: () => arrival.begin(),
  }
  const app = mount(OnlineStatus, { target: document.body, props })
  onTestFinished(() => unmount(app))
  const line = () => {
    flushSync()
    return document.querySelector('p')?.textContent
  }
  expect(line()).toBe('Connecting…')
  arrival.linkedNow(true)
  arrival.machine('starting')
  expect(line()).toBe('Starting machine…')
  arrival.machine('asleep', 'restart')
  expect(line()).toBe('Your machine could not start')
  document.querySelector('button')?.click()
  expect(line()).toBe('Connecting…')
  arrival.fail('This terminal is gone', true)
  flushSync()
  expect(document.querySelector('button')?.textContent).toBe('New online terminal')
})
