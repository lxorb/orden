import { withLook } from '../look'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'

const SITE = '/space/Site.url'
const MAIL = '/space/Mail.url'
vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  isNative: false,
  invoke: withLook((command: string, args?: Record<string, unknown>) =>
    Promise.resolve(
      command === 'read_note'
        ? `[InternetShortcut]\r\nURL=https://example.com/${String(args?.path).includes('Mail') ? 'mail' : 'site'}\r\n`
        : undefined,
    ),
  ),
}))
vi.mock('../../src/lib/windows/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/windows/src/api')>()),
  hearHere: () => Promise.resolve(() => undefined),
}))
vi.mock('@tauri-apps/api/event', () => ({ listen: () => Promise.resolve(() => undefined) }))
const { workspace } = await import('../../src/lib/workspace/src/api')
await import('../../src/lib/workspace-ports')
const { heldElsewhere } = await import('../../src/lib/web-tab/src/one-window.svelte')
const other = new BroadcastChannel('orden:web-notes')
const heard: Record<string, unknown>[] = []
other.onmessage = (event: MessageEvent<Record<string, unknown>>) => {
  heard.push(event.data)
}
afterAll(() => {
  other.close()
})
beforeEach(() => {
  heard.length = 0
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/space' }])
  workspace.activeSpaceId = 's'
})
test('a web page another window has open is shown there, not opened here', async () => {
  other.postMessage({ window: 'other', held: [[MAIL, 1]] })
  await vi.waitFor(() => expect(heldElsewhere(MAIL)).toBe(true))
  await workspace.openWeb(MAIL)
  expect(workspace.tabs).toEqual([])
  await vi.waitFor(() => expect(heard).toContainEqual(expect.objectContaining({ show: MAIL, to: 'other' })))
})
test('one both windows came to hold stays with whoever had it first', async () => {
  await workspace.openWeb(SITE)
  const tab = workspace.active
  if (!tab) throw new Error('nothing opened')
  await vi.waitFor(() => expect(heard).toContainEqual(expect.objectContaining({ held: [[SITE, expect.any(Number)]] })))
  other.postMessage({ window: 'other', held: [[SITE, 0]] })
  await vi.waitFor(() => expect(tab.path).toBeNull())
  expect(tab.kind).toBe('web')
  expect(tab.address).toBe('https://example.com/site')
})
