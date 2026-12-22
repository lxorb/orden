import { beforeEach, expect, test, vi } from 'vitest'
import { withLook } from './look'

const SITE = '/space/Site.url'
const handed: string[] = []
vi.mock('../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/platform/src/tauri')>()),
  isDesktop: false,
  isNative: true,
  isMobile: true,
  openExternal: (url: string) => {
    handed.push(url)
    return Promise.resolve()
  },
  invoke: withLook((command: string, args?: Record<string, unknown>) =>
    Promise.resolve(
      command === 'read_note' && args?.path === SITE
        ? '[InternetShortcut]\r\nURL=https://example.com/site\r\n'
        : undefined,
    ),
  ),
}))
const { workspace } = await import('../src/lib/workspace/src/api')
const { Tab } = await import('../src/lib/documents/src/api')
beforeEach(() => {
  handed.length = 0
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/space' }])
  workspace.activeSpaceId = 's'
})
test('a web page on the phone opens in the browser, not in Orden', async () => {
  await workspace.openWeb(SITE)
  expect(handed).toEqual(['https://example.com/site'])
  expect(workspace.tabs).toEqual([])
})
test('and a tab an older sitting left of it goes, its page in the browser instead', async () => {
  const note = workspace.opened.make({
    kind: 'web',
    path: SITE,
    name: 'Site.url',
    text: '',
    dirty: false,
  })
  workspace.tabs = [new Tab(note, workspace.panes.focusedId)]
  await workspace.openWeb(SITE)
  expect(handed).toEqual(['https://example.com/site'])
  expect(workspace.tabs).toEqual([])
})
