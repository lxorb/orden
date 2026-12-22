import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
const { tabMenu } = await import('./menu')
const { workspace } = await import('../../workspace/src/api')
type Tab = import('../../workspace/src/api').Tab
function tab(path: string | null, kind: Tab['kind'] = 'note'): Tab {
  const note = { path, kind, shared: null }
  return { id: 'one', path, kind, pinned: false, reading: false, note } as unknown as Tab
}
function labels(one: Tab): string[] {
  return tabMenu(one, workspace.panes.focusedId).flatMap((row) => (row ? [row.label] : []))
}
beforeEach(() => {
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/s' }])
  workspace.activeSpaceId = 's'
})
describe('Show in the file list', () => {
  test('is offered for a file that has a row', () => {
    expect(labels(tab('/s/work/plan.md'))).toContain('Show in the file list')
  })
  test('and not for one that has none', () => {
    expect(labels(tab('/elsewhere/plan.md'))).not.toContain('Show in the file list')
    expect(labels(tab(null, 'graph'))).not.toContain('Show in the file list')
  })
  test('is Show in Chats for a chat, which still reveals its path', () => {
    const reveal = vi.spyOn(workspace, 'revealNote').mockImplementation(() => undefined)
    for (const one of [tab('/s/Team.chat'), tab('/s/Team.chat', 'channel')]) {
      const menu = tabMenu(one, workspace.panes.focusedId)
      expect(labels(one)).not.toContain('Show in the file list')
      menu.find((row) => row?.label === 'Show in Chats')?.run()
    }
    expect(reveal.mock.calls).toEqual([['/s/Team.chat'], ['/s/Team.chat']])
    reveal.mockRestore()
  })
})
