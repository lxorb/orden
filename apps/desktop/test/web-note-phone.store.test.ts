import { expect, test, vi } from 'vitest'
import { withLook } from './look'

const SITE = '/space/Site.url'
const handed = vi.fn((_url: string) => Promise.resolve())
vi.mock('../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/platform/src/tauri')>()),
  isDesktop: false,
  isNative: true,
  isMobile: true,
  openExternal: handed,
  invoke: withLook((command: string, args?: Record<string, unknown>) =>
    Promise.resolve(
      command === 'read_note' && args?.path === SITE ? '[InternetShortcut]\r\nURL=https://example.com/\r\n' : undefined,
    ),
  ),
}))
const { workspace } = await import('../src/lib/workspace/src/api')
const { Tab } = await import('../src/lib/documents/src/api')
const holdSpaces = (...spaces: { id: string; name: string; root: string }[]) => workspace.changeSpaces(() => spaces)
test('a web page on the phone opens in the browser, and a tab an older sitting left of it goes', async () => {
  holdSpaces({ id: 's', name: 'Notes', root: '/space' })
  workspace.activeSpaceId = 's'
  const old = workspace.opened.make({ kind: 'web', path: SITE, name: 'Site.url', text: '', dirty: false })
  workspace.tabs = [new Tab(old, workspace.panes.focusedId)]
  for (const times of [1, 2]) {
    await workspace.openWeb(SITE)
    expect(handed).toHaveBeenCalledTimes(times)
    expect(workspace.tabs).toEqual([])
  }
  expect(handed).toHaveBeenLastCalledWith('https://example.com/')
})
