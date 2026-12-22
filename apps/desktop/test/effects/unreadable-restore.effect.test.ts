import { expect, test, vi } from 'vitest'
import { endLife, firstStart } from '../window-lives'

vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
vi.stubGlobal('requestIdleCallback', (run: () => void) => setTimeout(run, 0))
const disk = vi.hoisted(() => ({ current: null as import('../disk').Disk | null }))
vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  isDesktop: false,
  isNative: true,
  invoke: (command: string, args?: Record<string, unknown>) => {
    if (command === 'list_spaces') return Promise.resolve([{ name: 'Work', path: '/spaces/Work' }])
    if (!disk.current) throw new Error('no disk')
    return disk.current.invoke(command, args)
  },
}))
const BOARD = '/spaces/Work/Board.canvas'
const PLAN = '/spaces/Work/Plan.md'
test('a canvas that no longer reads is not reopened as a blank plane', async () => {
  const { Disk } = await import('../disk')
  disk.current = new Disk()
  disk.current.files.set(BOARD, '{"nodes":[{"id":"a","type":"text","text":"precious"}],"edges":[]}')
  disk.current.files.set(PLAN, '# Plan\n')
  localStorage.clear()
  {
    const { workspace } = await import('../../src/lib/workspace/src/api')
    await firstStart(workspace)
    workspace.changeSpaces(() => [{ id: 'work', name: 'Work', root: '/spaces/Work' }])
    workspace.activeSpaceId = 'work'
    await workspace.loadTree()
    await workspace.openEntry(PLAN)
    await workspace.openEntry(BOARD)
    expect(workspace.tabs.map((tab) => tab.name)).toEqual(['Plan.md', 'Board.canvas'])
    workspace.persist()
    await endLife(workspace)
  }
  const broken = '{"nodes":[{"id":"a","type":"text","text":"precious"}],"edges":[],}'
  disk.current.files.set(BOARD, broken)
  vi.resetModules()
  const { workspace } = await import('../../src/lib/workspace/src/api')
  await workspace.restore()
  await vi.waitFor(() => expect(workspace.tabs.map((tab) => tab.name)).toContain('Plan.md'))
  expect(workspace.tabs.map(({ name, coming }) => [name, coming])).toEqual([
    ['Plan.md', false],
    ['Board.canvas', true],
  ])
  expect(workspace.documentAt(BOARD)).toBeNull()
  await workspace.lookAgain()
  await workspace.writesSettled()
  expect(workspace.tabs.map((tab) => tab.coming)).toEqual([false, true])
  expect(disk.current.files.get(BOARD)).toBe(broken)
  await endLife(workspace)
})
const LECTURE = '/spaces/Work/Lecture.pages'
test('a notebook that does not read is not opened as a blank one, nor put back as one', async () => {
  const { Disk } = await import('../disk')
  disk.current = new Disk()
  const good = '{"nodes":[{"id":"a","type":"text","text":"precious"}],"edges":[]}'
  const broken = '{"nodes":[{"id":"a","type":"text","text":"precious"}],"edges":[],}'
  disk.current.files.set(LECTURE, broken)
  disk.current.files.set(PLAN, '# Plan\n')
  localStorage.clear()
  vi.resetModules()
  {
    const { workspace } = await import('../../src/lib/workspace/src/api')
    await firstStart(workspace)
    workspace.changeSpaces(() => [{ id: 'work', name: 'Work', root: '/spaces/Work' }])
    workspace.activeSpaceId = 'work'
    await workspace.loadTree()
    await workspace.openEntry(PLAN)
    await workspace.openEntry(LECTURE)
    expect(workspace.tabs.map((tab) => tab.name)).toEqual(['Plan.md'])
    expect(disk.current.files.get(LECTURE)).toBe(broken)
    disk.current.files.set(LECTURE, good)
    await workspace.openEntry(LECTURE)
    expect(workspace.tabs.map((tab) => tab.name)).toEqual(['Plan.md', 'Lecture.pages'])
    workspace.persist()
    await endLife(workspace)
  }
  disk.current.files.set(LECTURE, broken)
  vi.resetModules()
  const { workspace } = await import('../../src/lib/workspace/src/api')
  await workspace.restore()
  await vi.waitFor(() => expect(workspace.tabs.map((tab) => tab.name)).toContain('Plan.md'))
  expect(workspace.tabs.map(({ name, coming }) => [name, coming])).toEqual([
    ['Plan.md', false],
    ['Lecture.pages', true],
  ])
  expect(workspace.documentAt(LECTURE)).toBeNull()
  expect(disk.current.files.get(LECTURE)).toBe(broken)
  disk.current.files.set(LECTURE, good)
  await workspace.lookAgain()
  await vi.waitFor(() => expect(workspace.documentAt(LECTURE)?.latest).toBe(good))
})
