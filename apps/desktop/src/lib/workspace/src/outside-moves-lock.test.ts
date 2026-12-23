import { expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { memoryStorage } from '../../../../test/disk'

vi.mock('../../platform/src/tauri', (original) => machine(original))
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('./api')
await import('../../workspace-ports')
const { startAcross } = await import('./across')
await startAcross()
const { heardNews } = await import('./outside.svelte')
const { protection } = await import('../../protect/src/api')
async function setUp() {
  disk.reset()
  disk.folders.add('/s')
  disk.folders.add('/s/Old')
  disk.files.set('/s/Diary.md', 'secret diary\n')
  workspace.changeSpaces(() => [{ id: 'S', name: 's', root: '/s' }])
  workspace.activeSpaceId = 'S'
  await workspace.loadTree()
  protection.set('/s', '/s/Diary.md', 'password')
}
test('a locked note moved outside and a new note put in its place keeps its lock where it went', async () => {
  await setUp()
  disk.files.delete('/s/Diary.md')
  disk.files.set('/s/Old/Diary.md', 'secret diary\n')
  disk.files.set('/s/Diary.md', 'fresh page\n')
  await heardNews({
    root: '/s',
    scan: false,
    gone: false,
    changes: [
      {
        kind: 'renamed',
        from: '/s/Diary.md',
        path: '/s/Old/Diary.md',
        size: 1,
        mtime: 1,
        id: 'a',
        dir: false,
      },
      { kind: 'created', path: '/s/Diary.md', size: 1, mtime: 2, id: 'b', dir: false },
    ],
  })
  console.log('ways after move-and-recreate', JSON.stringify(protection.ways('/s')))
  expect(protection.agentsMay('/s/Old/Diary.md')).toBe(false)
})
test('two outside renames in a row, the second onto the first one’s old name, keep the lock on the moved note', async () => {
  await setUp()
  disk.files.set('/s/Plans.md', 'plans\n')
  await workspace.loadTree()
  disk.files.delete('/s/Diary.md')
  disk.files.set('/s/Old/Diary.md', 'secret diary\n')
  disk.files.delete('/s/Plans.md')
  disk.files.set('/s/Diary.md', 'plans\n')
  await heardNews({
    root: '/s',
    scan: false,
    gone: false,
    changes: [
      {
        kind: 'renamed',
        from: '/s/Diary.md',
        path: '/s/Old/Diary.md',
        size: 1,
        mtime: 1,
        id: 'a',
        dir: false,
      },
      {
        kind: 'renamed',
        from: '/s/Plans.md',
        path: '/s/Diary.md',
        size: 1,
        mtime: 1,
        id: 'p',
        dir: false,
      },
    ],
  })
  console.log('ways after rename chain', JSON.stringify(protection.ways('/s')))
  expect(protection.agentsMay('/s/Old/Diary.md')).toBe(false)
})
test('a locked note moved outside into a dot folder keeps its lock', async () => {
  await setUp()
  disk.folders.add('/s/.trash')
  disk.files.delete('/s/Diary.md')
  disk.files.set('/s/.trash/Diary.md', 'secret diary\n')
  await heardNews({
    root: '/s',
    scan: false,
    gone: false,
    changes: [
      {
        kind: 'renamed',
        from: '/s/Diary.md',
        path: '/s/.trash/Diary.md',
        size: 1,
        mtime: 1,
        id: 'a',
        dir: false,
      },
    ],
  })
  console.log('ways after move into dot folder', JSON.stringify(protection.ways('/s')))
  expect(protection.agentsMay('/s/.trash/Diary.md')).toBe(false)
})
test('a locked note another program renames over a second note locks the note it became', async () => {
  await setUp()
  disk.files.set('/s/Todo.md', 'todo\n')
  await workspace.loadTree()
  disk.files.delete('/s/Diary.md')
  disk.files.set('/s/Todo.md', 'secret diary\n')
  await heardNews({
    root: '/s',
    scan: false,
    gone: false,
    changes: [
      { kind: 'removed', path: '/s/Diary.md', dir: false, id: 'a' },
      { kind: 'modified', path: '/s/Todo.md', size: 13, mtime: 2, id: 'a', dir: false },
    ],
  })
  expect(protection.agentsMay('/s/Todo.md')).toBe(false)
})
test('a locked note another program moves into another space keeps its lock there', async () => {
  await setUp()
  disk.folders.add('/t')
  workspace.changeSpaces(() => [
    { id: 'S', name: 's', root: '/s' },
    { id: 'T', name: 't', root: '/t' },
  ])
  disk.files.delete('/s/Diary.md')
  disk.files.set('/t/Diary.md', 'secret diary\n')
  await heardNews({
    root: '/t',
    scan: false,
    gone: false,
    changes: [
      {
        kind: 'renamed',
        from: '/s/Diary.md',
        path: '/t/Diary.md',
        size: 13,
        mtime: 2,
        id: 'a',
        dir: false,
      },
    ],
  })
  expect(protection.agentsMay('/t/Diary.md')).toBe(false)
})
test('a locked note renamed over a second one inside a folder renamed in the same batch keeps its lock', async () => {
  await setUp()
  disk.folders.add('/s/Private')
  disk.files.set('/s/Private/Diary.md', 'secret diary\n')
  disk.files.set('/s/Private/Todo.md', 'todo\n')
  await workspace.loadTree()
  protection.set('/s', '/s/Private/Diary.md', 'password')
  disk.folders.delete('/s/Private')
  disk.files.delete('/s/Private/Diary.md')
  disk.files.delete('/s/Private/Todo.md')
  disk.folders.add('/s/Archive')
  disk.files.set('/s/Archive/Todo.md', 'secret diary\n')
  await heardNews({
    root: '/s',
    scan: false,
    gone: false,
    changes: [
      {
        kind: 'renamed',
        from: '/s/Private',
        path: '/s/Archive',
        size: 0,
        mtime: 1,
        id: 'f',
        dir: true,
      },
      { kind: 'removed', path: '/s/Archive/Diary.md', dir: false, id: 'a' },
      { kind: 'modified', path: '/s/Archive/Todo.md', size: 13, mtime: 2, id: 'a', dir: false },
    ],
  })
  expect(protection.agentsMay('/s/Archive/Todo.md')).toBe(false)
})
