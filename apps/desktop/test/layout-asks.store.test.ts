import { beforeEach, describe, expect, test, vi } from 'vitest'

const held = vi.hoisted(() => ({ disk: null as unknown as import('./disk').Disk }))
vi.mock('../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args?: Record<string, unknown>) => held.disk.invoke(command, args),
}))
const { Disk, memoryStorage } = await import('./disk')
held.disk = new Disk()
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('../src/lib/workspace/src/api')
const { serveWorkspace } = await import('../src/lib/workspace/src/services')
const { NoteDoc, Tab } = await import('../src/lib/documents/src/api')
const ended = vi.fn(() => expect(paths()).toEqual(['/s/a.md']))
const mayEnd = vi.fn((_closing: readonly { kind: string }[]): Promise<(() => void) | null> => Promise.resolve(ended))
serveWorkspace({ mayEnd })
const holdSpaces = (...spaces: { id: string; name: string; root: string }[]) => workspace.changeSpaces(() => spaces)
const paths = () => workspace.tabs.map((tab) => tab.path)
const closed = () => workspace.closed.stack.map((one) => one.draft.kind).sort()
describe('a layout of one note put over', () => {
  beforeEach(async () => {
    await workspace.writesSettled()
    held.disk.reset()
    for (const name of ['a', 'b']) held.disk.files.set(`/s/${name}.md`, '')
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
