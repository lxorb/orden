import { beforeEach, expect, test, vi } from 'vitest'
import { withLook } from '../../../../test/look'

const SITE = '/space/Site.url'
const BLANK = '/space/Blank.url'
const BINARY = '/space/Binary.webloc'
const handed: string[] = []
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: false,
  isNative: false,
  openExternal: async (url: string) => void handed.push(url),
  invoke: withLook((command: string, args?: Record<string, unknown>) =>
    Promise.resolve(
      command === 'read_note' && args?.path === SITE
        ? '[InternetShortcut]\r\nURL=https://example.com/site\r\n'
        : command === 'read_note' && args?.path === BINARY
          ? 'bplist00\u00d1\u0001\u0002SURL'
          : command === 'read_note'
            ? '[InternetShortcut]\r\n'
            : (command === 'path_exists' || command === 'file_there') && args?.path === BINARY
              ? true
              : undefined,
    ),
  ),
}))
const { workspace } = await import('./api')
const { notice } = await import('../../ui-kit/src/api')
beforeEach(() => {
  handed.length = 0
  notice.only()
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/space' }])
  workspace.activeSpaceId = 's'
})
test('a web page in a browser opens its address in a new tab, not in Orden', async () => {
  await workspace.openWeb(SITE)
  expect(handed).toEqual(['https://example.com/site'])
  expect(workspace.tabs).toEqual([])
})
test('a web page with no address yet opens in Orden, where its bar can take one', async () => {
  await workspace.openWeb(BLANK)
  expect(handed).toEqual([])
  expect(workspace.tabs.map((one) => [one.kind, one.path])).toEqual([['web', BLANK]])
})
test('a .webloc that says no address opens nothing, and says it could not be read', async () => {
  await workspace.openWeb(BINARY)
  expect(workspace.tabs).toEqual([])
  expect(notice.now).toBe('That file could not be read')
})
