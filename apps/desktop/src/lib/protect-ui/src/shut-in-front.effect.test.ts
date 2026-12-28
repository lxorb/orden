import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { registerCommandRows, showLarge } from '@orden/contracts'
import { idle } from '../../../../test/effects/settle'

vi.mock('../../history/src/versions', () => ({
  versionsOf: () => Promise.resolve([{ at: 1, size: 20, path: null, by: '' }]),
  versionText: () => Promise.resolve('what nobody may read'),
}))
const { workspace } = await import('../../workspace/src/api')
const { unlocks } = await import('../../protect/src/unlocked.svelte')
const { appCommands } = await import('../../commands/src/api')
const { exportCommands } = await import('../../export/src/api')
registerCommandRows('export', () => Promise.resolve(exportCommands))
const appMenu = await (await import('../../native-menu/src/api')).appMenuRows()
const { openTarget } = await import('../../export/src/context')
const { choices } = await import('../../modes/src/api')
const { menu } = await import('../../ui-kit/src/api')
const ContextMenu = (await (await import('../../context-menu/src/api')).loadContextMenu()).default
await import('../../ui-controls/src/api')
const { DIVIDER } = await import('../../ui-kit/src/menu-item')
const History = (await (await import('../../history/src/api')).loadHistory()).default
type MenuItem = import('../../ui-kit/src/menu-item').MenuItem
const ROOT = '/space'
const NOTE = `${ROOT}/Diary.md`
const LOCK = { root: ROOT, key: 'Diary.md', way: 'password' as const }
beforeEach(() => {
  workspace.changeSpaces(() => [{ id: 'space', name: 'Space', root: ROOT }])
  workspace.protection.set(ROOT, NOTE, 'password')
  unlocks.lockAll()
  vi.spyOn(workspace, 'active', 'get').mockReturnValue({
    id: 'diary',
    kind: 'note',
    path: NOTE,
    doc: 'what nobody may read\n\n---\n\nnor this',
    name: 'Diary.md',
    note: { path: NOTE, kind: 'note', text: 'what nobody may read' },
  } as never)
})
afterEach(() => {
  vi.restoreAllMocks()
  menu.hide()
  unlocks.lockAll()
  workspace.protection.set(ROOT, NOTE, null)
  choices.pandoc = false
})
const rows = (groups: ReturnType<typeof appMenu>): MenuItem[] =>
  groups.flatMap((group) => group.rows).filter((one): one is MenuItem => one !== DIVIDER)
describe('a shut note in front', () => {
  test('offers no export, with Pandoc or without', () => {
    expect(exportCommands().filter((one) => !one.disabled)).toEqual([])
    choices.pandoc = true
    expect(exportCommands().filter((one) => !one.disabled)).toEqual([])
  })
  test('offers neither printing nor its version history', () => {
    const open = appCommands().filter((one) => ['print', 'history'].includes(one.id))
    expect(open.every((one) => one.disabled)).toBe(true)
    const file = rows(appMenu({ view: undefined } as never)).filter((one) =>
      ['Print', 'Version history'].includes(one.label),
    )
    expect(file.map((one) => [one.label, one.disabled])).toEqual([
      ['Print', true],
      ['Version history', true],
    ])
  })
  test('gives its words to nothing that was offered before it shut', () => {
    expect(() => openTarget()).toThrow()
    unlocks.unlock([LOCK])
    expect(openTarget().source).toContain('what nobody may read')
  })
  test('takes away the large picture and the menu over it that were open when it locked', async () => {
    unlocks.unlock([LOCK])
    const menus = mount(ContextMenu, { target: document.body })
    showLarge('data:image/gif;base64,R0lGODlhAQABAAAAACw=', 'Lake')
    await vi.waitFor(() => expect(document.querySelector('.lightbox')).not.toBeNull())
    menu.show(new MouseEvent('contextmenu'), [{ label: 'Copy', icon: [], run: () => undefined }])
    flushSync()
    unlocks.close([LOCK])
    expect(menu.open).toBe(false)
    await vi.waitFor(() => expect(document.querySelector('.lightbox')).toBeNull())
    void unmount(menus)
  })
  test('closes its version history, and reads no version', async () => {
    const target = document.createElement('div')
    document.body.append(target)
    const shown = mount(History, { target, props: { open: true }, intro: false })
    await idle(50)
    expect(document.body.textContent).not.toContain('what nobody may read')
    expect(document.querySelector('[role=dialog]')).toBeNull()
    void unmount(shown)
    target.remove()
  })
})
