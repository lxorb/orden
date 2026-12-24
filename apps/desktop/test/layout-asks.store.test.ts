import { beforeEach, describe, expect, test, vi } from 'vitest'
import { disk, machine } from './machine'

vi.mock('../src/lib/platform/src/tauri', () => machine())
const { workspace } = await import('../src/lib/workspace/src/api')
const { serveWorkspace } = await import('../src/lib/workspace/src/services')
const { NoteDoc, Tab } = await import('../src/lib/documents/src/api')
const ended = vi.fn(() => expect(paths()).toEqual(['/s/a.md']))
const mayEnd = vi.fn((_closing: readonly { kind: string }[]): Promise<(() => void) | null> => Promise.resolve(ended))
serveWorkspace({ mayEnd })
const holdSpaces = (...spaces: { id: string; name: string; root: string }[]) => workspace.changeSpaces(() => spaces)
const paths = () => workspace.tabs.map((tab) => tab.path)
const closed = () => workspace.closed.stack.map((one) => one.draft.kind).sort()
test('a draft whose space is gone is written nowhere by itself, and its reader is asked where it goes', async () => {
  const askPlace = vi.fn()
  serveWorkspace({ askPlace })
  disk.reset()
  holdSpaces({ id: 'A', name: 'a', root: '/a' }, { id: 'B', name: 'b', root: '/b' })
  await workspace.showSpace('B')
  workspace.openUnsaved('note', 'only for me')
  const tab = workspace.active!
  holdSpaces({ id: 'A', name: 'a', root: '/a' })
  await workspace.showSpace('A')
  expect(await workspace.save(tab, undefined, undefined, true)).toBeNull()
  expect(askPlace).not.toHaveBeenCalled()
  expect(await workspace.save(tab)).toBeNull()
  expect(askPlace.mock.calls[0]?.[0]).toBe(tab.id)
  expect([[...disk.files.keys()], tab.doc]).toEqual([[], 'only for me'])
})
describe('a layout of one note put over', () => {
  beforeEach(async () => {
    await workspace.writesSettled()
    disk.reset()
    for (const name of ['a', 'b']) disk.files.set(`/s/${name}.md`, '')
    holdSpaces({ id: 'S', name: 's', root: '/s' })
    workspace.activeSpaceId = 'S'
    workspace.tabs = []
    workspace.closed.stack = []
    await workspace.loadTree()
    await workspace.open('/s/a.md')
    workspace.saveLayout('just a')
    mayEnd.mockClear()
  })
  test('a terminal asks first: refused, all stays; agreed, all goes and can be reopened', async () => {
    const draft = { kind: 'terminal' as const, path: null, name: 'Terminal', text: '', dirty: false }
    workspace.tabs = [new Tab(new NoteDoc(draft, () => undefined), workspace.panes.focusedId)]
    await workspace.open('/s/b.md')
    mayEnd.mockResolvedValueOnce(null)
    await workspace.useLayout('just a')
    expect([paths(), closed()]).toEqual([[null, '/s/b.md'], []])
    await workspace.useLayout('just a')
    expect([paths(), closed()]).toEqual([['/s/a.md'], ['note', 'terminal']])
    expect(mayEnd.mock.calls.map(([tabs]) => tabs.some((tab) => tab.kind === 'terminal'))).toEqual([true, true])
    expect(ended).toHaveBeenCalledOnce()
    expect(workspace.closed.stack.at(-1)?.batch).toBeDefined()
  })
})
