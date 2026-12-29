import { disk, machine } from '../machine'
import { fakeLocks } from '../fake-locks'
import { elapse } from './settle'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const SITE = '/space/Site.url'
const MAIL = '/space/Mail.url'
vi.mock('../../src/lib/platform/src/tauri', () => machine())
vi.mock('../../src/lib/windows/src/api', () => ({
  hearHere: () => Promise.resolve(() => undefined),
  hearPresses: () => Promise.resolve(),
}))
vi.mock('@tauri-apps/api/event', () => ({ listen: () => Promise.resolve(() => undefined) }))
Object.defineProperty(navigator, 'locks', { configurable: true, value: fakeLocks() })
const { Windows } = await import('../../src/lib/platform/src/api')
const { workspace } = await import('../../src/lib/workspace/src/api')
await import('../../src/lib/workspace-ports')
await import('../../src/lib/web-tab/src/one-window.svelte')
const other = new Windows(() => new BroadcastChannel('orden:windows'))
const free: (() => void)[] = []
const holds = (path: string) =>
  new Promise<void>((held) => {
    void navigator.locks.request(`orden:web-page:${path}`, () => {
      held()
      return new Promise<void>((done) => free.push(done))
    })
  })
const isHeld = async (path: string) =>
  (await navigator.locks.query()).held?.some((one) => one.name === `orden:web-page:${path}`) === true
beforeEach(() => {
  disk.files.set(SITE, '[InternetShortcut]\r\nURL=https://example.com/site\r\n')
  disk.files.set(MAIL, '[InternetShortcut]\r\nURL=https://example.com/mail\r\n')
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/space' }])
  workspace.activeSpaceId = 's'
})
afterEach(() => {
  vi.useRealTimers()
  for (const done of free.splice(0)) done()
})
test('a web page another window has open is shown there, not opened here', async () => {
  await holds(MAIL)
  const shown: unknown[] = []
  const stop = other.answers('web-page', (path) => shown.push(path) > 0)
  await workspace.openWeb(MAIL)
  expect(workspace.tabs).toEqual([])
  expect(shown).toEqual([MAIL])
  stop()
})
test('one a window has open that does not answer opens here, beside that one', async () => {
  await holds(MAIL)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const opening = workspace.openWeb(MAIL)
  await elapse(10_000)
  vi.useRealTimers()
  await opening
  const tab = workspace.active
  await vi.waitFor(() => expect(tab?.path).toBeNull())
  expect([tab?.kind, tab?.address]).toEqual(['web', 'https://example.com/mail'])
})
test('one that is open here is this window’s until it is closed, and is shown when asked for', async () => {
  await workspace.openWeb(SITE)
  await vi.waitFor(async () => expect(await isHeld(SITE)).toBe(true))
  const tab = workspace.active
  expect(tab?.path).toBe(SITE)
  expect(await other.ask('web-page', SITE)).toBe(true)
  workspace.tabs = []
  await vi.waitFor(async () => expect(await isHeld(SITE)).toBe(false))
  await workspace.openWeb(SITE)
  await vi.waitFor(async () => expect(await isHeld(SITE)).toBe(true))
  expect(workspace.active?.path).toBe(SITE)
})
