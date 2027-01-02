import { placeWritten } from '@orden/markdown/links'
import { expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../../test/storage'
import './host-here'

const root = '/notes/Papers'
vi.mock('../../../platform/src/api', () => ({
  onDisk: (path: string) => Promise.resolve(path === `${root}/late.pdf` ? 'there' : 'unread'),
}))
const kept = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(kept))
const { spaceSets, workspace } = await import('../../../workspace/src/api')
const { chatSpaces } = await import('../../../gates/src/api')
const { links } = await import('../../../link-index/src/api')
const { host } = await (await import('../api')).chatHosting()
const { openChat } = await import('./open')
chatSpaces.everywhere = true
const chatOf = (id: string | null) => workspace.tabs.find((one) => one.id === id && one.kind === 'channel')?.path
test.each([false, true])(
  'a chat asked for in one space opens there while another space holds its tab, archived: %s (#2256)',
  async (archived) => {
    await spaceSets()
    const a = { id: `a${archived}`, name: 'A', root: `/notes/A${archived}` }
    const b = { id: `b${archived}`, name: 'B', root: `/notes/B${archived}` }
    const path = `${a.root}/Team.chat`
    workspace.changeSpaces(() => [{ ...a }, { ...b }])
    await workspace.showSpace(a.id)
    openChat(path)
    const there = workspace.activeTabId
    expect(chatOf(there)).toBe(path)
    await workspace.showSpace(b.id)
    if (archived) workspace.archivedSpaces.set(a.root, true)
    openChat(path)
    const here = workspace.activeTabId
    expect(workspace.activeSpaceId).toBe(b.id)
    expect(chatOf(here)).toBe(path)
    expect(here).not.toBe(there)
    expect(workspace.tabHere((one) => one.id === here)).not.toBe(null)
    expect(workspace.tabs.some((one) => one.id === there)).toBe(true)
    openChat(path)
    expect([workspace.activeSpaceId, workspace.activeTabId]).toEqual([b.id, here])
  },
)
test.each([
  ['a%20paper.pdf#page=2', 'a paper.pages.pdf', 2],
  ['Gone.md', 'Gone.md', null],
  ['late.pdf', 'late.pdf', null],
])('a link in a message opens the file it names, or what that file is called now: %s', async (href, path, page) => {
  workspace.changeSpaces(() => [{ id: 'p', name: 'Papers', root }])
  void links.build(root)
  links.fileWritten(root, 'a paper.pages.pdf')
  links.fileWritten(root, 'C/late.pages.pdf')
  const follow = vi.spyOn(workspace, 'followLink').mockResolvedValue()
  host().openPlace(placeWritten(href), `${root}/Team.chat`)
  await vi.waitFor(() => expect(follow).toHaveBeenCalled())
  expect(follow.mock.calls.map(([jump]) => jump)).toEqual([expect.objectContaining({ path, page })])
  follow.mockRestore()
})
