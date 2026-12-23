import { describe, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { memoryStorage } from '../../../../test/disk'

vi.mock('../../platform/src/tauri', (original) => machine(original, { isDesktop: false }))
vi.stubGlobal('localStorage', memoryStorage())
const shown = (ws: { panes: { all: { id: string }[] }; tabsIn(pane: string): { path: string | null }[] }) =>
  ws.panes.all.flatMap((one) => ws.tabsIn(one.id).map((tab) => tab.path))
const WORK = { id: 'work', name: 'Work', root: '/spaces/Work' }
const FOOD = { id: 'food', name: 'Food', root: '/spaces/Food' }
describe('the shown space going away in another window', () => {
  test('shows the space that takes its place with that space’s own tabs', async () => {
    disk.folders.add(WORK.root).add(FOOD.root)
    disk.files.set(`${WORK.root}/Plan.md`, '# Plan\n')
    disk.files.set(`${FOOD.root}/Food.md`, '# Food\n')
    const { workspace } = await import('./workspace.svelte')
    workspace.changeSpaces(() => [{ ...WORK }, { ...FOOD }])
    workspace.activeSpaceId = 'work'
    const { sets } = await import('./sets.svelte')
    await workspace.open(`${WORK.root}/Plan.md`)
    await workspace.selectSpace('food')
    await workspace.open(`${FOOD.root}/Food.md`)
    await workspace.selectSpace('work')
    expect(shown(workspace)).toEqual([`${WORK.root}/Plan.md`])
    disk.folders.delete(WORK.root)
    disk.files.delete(`${WORK.root}/Plan.md`)
    await workspace.loadSpaces()
    expect(workspace.activeSpaceId).toBe('food')
    expect(shown(workspace)).toEqual([`${FOOD.root}/Food.md`])
    expect(workspace.tabs.map((tab) => tab.path)).not.toContain(`${WORK.root}/Plan.md`)
    expect(sets.tabsOf('work')).toEqual([])
  })
})
