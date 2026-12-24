import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from './disk'
import { withLook } from './look'

vi.mock('../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/platform/src/tauri')>()),
  invoke: withLook((command: string) => Promise.resolve(command === 'read_note' ? '# a' : undefined)),
}))
vi.stubGlobal('localStorage', memoryStorage())
const { workspace, essentials } = await import('../src/lib/workspace/src/api')
const { keepAsTab, openEssential } = await essentials()
const { droppedEssential } = await import('../src/lib/tab-strip/src/essential-drop')
const [NOTES, NEXT] = ['/space/Notes.md', '/space/Next.md']
const entry = (path: string, is_dir = false) => {
  return { name: path.slice(path.lastIndexOf('/') + 1), path, is_dir, modified: 0, created: 0, children: [] }
}
const note = (path: string) => ({ kind: 'note' as const, path, text: '' })
const holdSpaces = (...spaces: { id: string; name: string; root: string }[]) => workspace.changeSpaces(() => spaces)
const strip = () => workspace.tabsIn(workspace.panes.focusedId).map((one) => one.path)
beforeEach(() => {
  holdSpaces({ id: 's', name: 'Space', root: '/space' })
  workspace.activeSpaceId = 's'
  workspace.tree = { ...entry('/space', true), children: [entry(NOTES), entry(NEXT)] }
  workspace.bookmarks.put('/space', [])
  workspace.bookmarks.put('/space', [note('Notes.md')])
  workspace.panes.collapse()
  workspace.tabs = []
  workspace.activeTabId = null
  workspace.previewTabId = null
})
describe('an essential', () => {
  test('pressed opens outside the strip, two pressed at once alike', async () => {
    workspace.bookmarks.put('/space', [note('Notes.md'), note('Next.md')])
    await Promise.all([openEssential(NOTES), openEssential(NEXT)])
    expect(workspace.tabs.map((one) => one.essential)).toEqual([NOTES, NEXT])
    expect([strip(), workspace.essentialsComing]).toEqual([[], []])
  })
  test('double clicked is a tab of the strip, and the tile then opens a view of its own', async () => {
    await openEssential(NOTES)
    const shown = workspace.active
    await keepAsTab(NOTES)
    expect([strip(), workspace.active, shown?.essential]).toEqual([[NOTES], shown, null])
    await openEssential(NOTES)
    expect(workspace.active).not.toBe(shown)
    expect(workspace.active?.essential).toBe(NOTES)
  })
  test('pressed while the window is split is a tab of the strip, and no pane loses what it showed', async () => {
    workspace.openBlank('Left', '# Left')
    workspace.panes.split('row', workspace.panes.focusedId)
    workspace.openBlank('Right', '# Right')
    const showing = workspace.tabs.map((one) => one.id)
    await openEssential(NOTES)
    expect(strip()).toContain(NOTES)
    expect(workspace.active).toMatchObject({ path: NOTES, essential: null })
    expect(workspace.tabs.map((one) => one.id)).toEqual(expect.arrayContaining(showing))
  })
  test('dragged into the strip is kept as it was where it was let go, and a bookmark that is no note is no tab', async () => {
    workspace.openBlank('First', '# First')
    workspace.openBlank('Second', '# Second')
    const second = workspace.activeTabId
    const paneId = workspace.panes.focusedId
    await openEssential(NOTES)
    const shown = workspace.active!
    shown.scroll = 240
    expect(await droppedEssential(0, { kind: 'strip', paneId, before: second })).toBe(shown.id)
    expect(strip().map((path) => path === NOTES)).toEqual([false, true, false])
    expect(workspace.active).toBe(shown)
    expect([shown.essential, shown.scroll]).toEqual([null, 240])
    workspace.bookmarks.put('/space', [{ kind: 'search', path: '', text: 'tea' }])
    expect(await droppedEssential(0, { kind: 'strip', paneId, before: null })).toBeNull()
    expect(workspace.tabs).toHaveLength(3)
  })
})
