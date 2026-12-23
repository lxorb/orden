import { beforeEach, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'

const SITE = '/space/Site.url'
const BLANK = '/space/Blank.url'
const BINARY = '/space/Binary.webloc'
const handed: string[] = []
vi.mock('../../platform/src/tauri', (original) =>
  machine(original, {
    isDesktop: false,
    isNative: false,
    openExternal: async (url: string) => void handed.push(url),
  }),
)
const { workspace } = await import('./api')
const { unread } = await import('./notices.svelte')
beforeEach(() => {
  handed.length = 0
  disk.files.set(SITE, '[InternetShortcut]\r\nURL=https://example.com/site\r\n').set(BLANK, '[InternetShortcut]\r\n')
  disk.files.set(BINARY, 'bplist00\u00d1\u0001\u0002SURL')
  unread.dismiss()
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
  expect(unread.shown).toBe(true)
})
