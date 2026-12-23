import { expect, test, vi } from 'vitest'
import { disk, machine } from './machine'

const SITE = '/space/Site.url'
const handed = vi.fn((_url: string) => Promise.resolve())
vi.mock('../src/lib/platform/src/tauri', (original) =>
  machine(original, { isDesktop: false, isMobile: true, openExternal: handed }),
)
const { workspace } = await import('../src/lib/workspace/src/api')
const { Tab } = await import('../src/lib/documents/src/api')
const holdSpaces = (...spaces: { id: string; name: string; root: string }[]) => workspace.changeSpaces(() => spaces)
test('a web page on the phone opens in the browser, and a tab an older sitting left of it goes', async () => {
  disk.files.set(SITE, '[InternetShortcut]\r\nURL=https://example.com/\r\n')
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
