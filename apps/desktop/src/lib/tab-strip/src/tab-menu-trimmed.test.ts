import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

const windowed = vi.hoisted(() => ({ calls: [] as boolean[] }))
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  invoke: () => Promise.resolve(undefined),
  currentWindow: () =>
    Promise.resolve({
      setFullscreen: (on: boolean) => {
        windowed.calls.push(on)
        return Promise.resolve()
      },
    }),
}))
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('../../workspace/src/api')
const { NoteDoc, Tab } = await import('../../documents/src/api')
const { fullscreen } = await import('../../ui-kit/src/api')
const { runEntry, shortcuts } = await import('../../shortcuts/src/api')
const { webTabKind } = await import('../../web-tab/src/tab-kind')
const { tabMenu } = await import('./menu')
const { unloadTabs } = await import('./unload-choice.svelte')
const { chosen } = await import('./picking.svelte')
type Tab = import('../../workspace/src/api').Tab
type TabKind = import('../../tab-kinds/src/api').TabKind
function add(kind: TabKind, name: string): Tab {
  const doc = new NoteDoc({ kind, path: null, name, text: '', dirty: false }, () => undefined)
  const tab = new Tab(doc, workspace.panes.focusedId)
  workspace.tabs = [...workspace.tabs, tab]
  return tab
}
const rows = (tab: Tab) => tabMenu(tab, tab.paneId).flatMap((row) => (row ? [row] : []))
const labels = (tab: Tab) => rows(tab).map((row) => row.label)
const GONE = ['Reload', 'Unload tabs to the right', 'Close tabs to the right', 'Close all', 'Full window']
beforeEach(() => {
  workspace.panes.collapse()
  workspace.tabs = []
  unloadTabs.set(true)
  windowed.calls = []
})
afterEach(async () => {
  await fullscreen.leave()
  workspace.panes.fills = null
  vi.restoreAllMocks()
})
describe("a tab's menu (lxorb/orden-issues#2009)", () => {
  test('offers no Reload, nothing to the right and no Close all, for a note, a page or a pick', () => {
    const one = add('note', 'One')
    const two = add('web', 'Two')
    add('note', 'Three')
    for (const tab of workspace.tabs) workspace.activate(tab.id)
    for (const tab of [one, two]) for (const gone of GONE) expect(labels(tab), gone).not.toContain(gone)
    expect(webTabKind.menu?.(two.id).map((row) => row?.label)).not.toContain('Reload')
    chosen.hold(workspace.panes.focusedId, [one.id, two.id])
    for (const gone of GONE) expect(labels(one), gone).not.toContain(gone)
    chosen.drop([one.id, two.id])
    expect(labels(one)).toEqual(expect.arrayContaining(['Close', 'Close others', 'Unload tab', 'Unload other tabs']))
  })
  test('Fullscreen is the F11 row itself: same key, same window going full screen, same tab filling it', async () => {
    const one = add('note', 'One')
    const two = add('note', 'Two')
    workspace.activate(two.id)
    const row = rows(one).find((entry) => entry.label === 'Fullscreen')
    expect(row?.hint).toBe(shortcuts.hint('app.fullscreen'))
    expect(row?.hint).not.toBe(shortcuts.hint('app.fill-tab'))
    row?.run()
    await vi.waitFor(() => expect(windowed.calls).toEqual([true]))
    expect(fullscreen.on).toBe(true)
    expect(workspace.activeTabId).toBe(one.id)
    expect(workspace.panes.fills).toBe(workspace.panes.focusedId)
    const byMenu = { on: fullscreen.on, fills: workspace.panes.fills, calls: [...windowed.calls] }
    rows(one)
      .find((entry) => entry.label === 'Leave fullscreen')
      ?.run()
    await vi.waitFor(() => expect(windowed.calls).toEqual([true, false]))
    expect(fullscreen.on).toBe(false)
    expect(workspace.panes.fills).toBeNull()
    windowed.calls = []
    runEntry('app.fullscreen', { palette: () => undefined, fullscreen: () => void fullscreen.toggle(workspace.panes) })
    await vi.waitFor(() => expect(windowed.calls).toEqual([true]))
    expect({ on: fullscreen.on, fills: workspace.panes.fills, calls: [...windowed.calls] }).toEqual(byMenu)
  })
})
