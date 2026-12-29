import { expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'

const kept = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(kept))
const { spaceSets, workspace } = await import('../../workspace/src/api')
const { readViewSpec } = await import('../../tab-kinds/src/api')
const { showTodos } = await import('./todos-entry')
const isTodos = (id: string | null) => {
  const tab = workspace.tabs.find((one) => one.id === id)
  return !!tab && tab.kind === 'view' && readViewSpec(tab.doc)?.builtin === 'todos'
}
test.each([false, true])(
  'Todos asked for in one space opens there while another space holds its board, archived: %s (#2256)',
  async (archived) => {
    await spaceSets()
    workspace.tabs = []
    const a = { id: `a${archived}`, name: 'A', root: `/notes/A${archived}` }
    const b = { id: `b${archived}`, name: 'B', root: `/notes/B${archived}` }
    workspace.changeSpaces(() => [{ ...a }, { ...b }])
    await workspace.showSpace(a.id)
    showTodos()
    const there = workspace.activeTabId
    expect(isTodos(there)).toBe(true)
    await workspace.showSpace(b.id)
    if (archived) workspace.archivedSpaces.set(a.root, true)
    showTodos()
    const here = workspace.activeTabId
    expect(workspace.activeSpaceId).toBe(b.id)
    expect(isTodos(here)).toBe(true)
    expect(here).not.toBe(there)
    expect(workspace.tabHere((one) => one.id === here)).not.toBe(null)
    expect(workspace.tabs.some((one) => one.id === there)).toBe(true)
    showTodos()
    expect([workspace.activeSpaceId, workspace.activeTabId]).toEqual([b.id, here])
  },
)
test('a tab of the to-dos an older build opened for one space is brought forward, not opened twice', async () => {
  workspace.changeSpaces(() => [{ id: 'old', name: 'Old', root: '/notes/Old' }])
  await workspace.showSpace('old')
  workspace.tabs = []
  const older = workspace.openView(JSON.stringify({ builtin: 'todos', space: 'Old' }), 'Todos', null)
  workspace.openView('{}', 'Other', null)
  showTodos()
  expect(workspace.activeTabId).toBe(older.id)
})
