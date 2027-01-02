import { providePort } from '@orden/contracts'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { SpaceRoles } from '../../../../test/roles'

providePort('archive', {
  archive: () => Promise.resolve(),
  unarchive: () => Promise.resolve(),
  show: () => Promise.resolve(),
})
const { tabMenu, trailMenu } = await import('./menu')
const { workspace } = await import('../../workspace/src/api')
const { chatSpaces } = await import('../../gates/src/api')
const { account } = await import('../../accounts/src/api')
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
test('a row of the Back menu goes to the note it names, though the way back changed while the menu stood open', () => {
  const walk = vi.spyOn(workspace, 'walk').mockResolvedValue(undefined)
  const one = Object.assign(tab('/s/d.md'), { trail: ['/s/a.md', '/s/b.md', '/s/a.md', '/s/d.md'], at: 3 })
  const press = (at: number) => trailMenu(one)[at]?.run()
  press(2)
  const [a, b] = trailMenu(one)
  one.trail = ['/s/a.md', '/s/d.md', '/s/e.md']
  a?.run()
  b?.run()
  expect(walk.mock.calls.map(([to]) => one.trail[to] ?? to)).toEqual(['/s/a.md', '/s/a.md', -1])
  walk.mockRestore()
})
describe('a tab whose file is put away or deleted', () => {
  const closing = (path: string | null) => labels(tab(path)).slice(-2)
  test('ends with both, archived or not, and apart from Close', () => {
    const said = labels(tab('/s/plan.md'))
    expect(said.slice(-2)).toEqual(['Archive', 'Delete'])
    expect(said.indexOf('Close')).toBeLessThan(said.length - 3)
    workspace.archive.change('/s', ['plan.md'], [])
    expect(closing('/s/plan.md')).toEqual(['Unarchive', 'Delete'])
    workspace.archive.forget('/s')
  })
  test('offers neither for a file the account may only read, one in no space, or a tab with no file', () => {
    const theirs = new SpaceRoles()
    for (const one of [tab('/elsewhere/plan.md'), tab(null, 'graph')]) expect(labels(one)).not.toContain('Delete')
    theirs.add('/s')
    for (const act of ['Archive', 'Delete']) expect(labels(tab('/s/plan.md'))).not.toContain(act)
    theirs.clear()
  })
})
describe('Show in the file list', () => {
  test('is offered for a file that has a row', () => {
    expect(labels(tab('/s/work/plan.md'))).toContain('Show in the file list')
  })
  test('and not for one that has none', () => {
    expect(labels(tab('/elsewhere/plan.md'))).not.toContain('Show in the file list')
    expect(labels(tab(null, 'graph'))).not.toContain('Show in the file list')
  })
  test('is Show in Chats for a chat, only where there is a Chats panel, and still reveals its path', () => {
    expect(labels(tab('/s/Team.chat', 'channel')).filter((one) => one.startsWith('Show in'))).toEqual([])
    Object.defineProperty(account, 'accountId', { get: () => 'ana', configurable: true })
    chatSpaces.everywhere = true
    const reveal = vi.spyOn(workspace, 'revealNote').mockImplementation(() => undefined)
    for (const one of [tab('/s/Team.chat'), tab('/s/Team.chat', 'channel')]) {
      const menu = tabMenu(one, workspace.panes.focusedId)
      expect(labels(one)).not.toContain('Show in the file list')
      menu.find((row) => row?.label === 'Show in Chats')?.run()
    }
    expect(reveal.mock.calls).toEqual([['/s/Team.chat'], ['/s/Team.chat']])
    reveal.mockRestore()
    chatSpaces.everywhere = false
  })
})
