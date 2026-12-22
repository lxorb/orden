import '../../sync-ports'
import { providePort } from '@orden/contracts'
import { expect, test, vi } from 'vitest'

const { Disk, memoryStorage } = await import('../../../../test/disk')
const d = new Disk()
providePort('backend.web', {
  invoke: <T>(command: string, args?: Record<string, unknown>) => d.invoke(command, args) as Promise<T>,
})
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('./api')
await (await (await import('./api')).acrossStarting()).startAcross()
const { sync } = await import('../../sync-store/src/api')
const ROOT = '/spaces/Theirs'
const PATH = `${ROOT}/a.md`
test('words a save may not write, once the space became one shared to read, are not tried again and tell no failure', async () => {
  d.folders.add(ROOT)
  d.files.set(PATH, 'mine\n')
  workspace.changeSpaces(() => [{ id: 'theirs', name: 'Theirs', root: ROOT }])
  workspace.activeSpaceId = 'theirs'
  await workspace.loadTree()
  await workspace.open(PATH)
  const note = workspace.tabs[0]!.note
  const gate = providePort('writes.gate', {
    refuses: (path) => (path.startsWith(`${ROOT}/`) ? 'read' : null),
    holdsSpaceAt: (path) => path === ROOT,
  })
  try {
    note.replace('mine, changed\n')
    for (let round = 0; round < 4; round++) await workspace.writesSettled()
    expect(workspace.writing).toBe(false)
    expect(d.files.get(PATH)).toBe('mine\n')
    expect(sync.status).not.toBe('error')
  } finally {
    gate()
    providePort('writes.gate', { refuses: () => null, holdsSpaceAt: () => false })
  }
})
test('and the same when a move or a rename settles them first', async () => {
  d.folders.add(ROOT)
  d.files.set(PATH, 'mine\n')
  workspace.changeSpaces(() => [{ id: 'theirs', name: 'Theirs', root: ROOT }])
  workspace.activeSpaceId = 'theirs'
  await workspace.loadTree()
  await workspace.open(PATH)
  const note = workspace.tabs[0]!.note
  const gate = providePort('writes.gate', {
    refuses: (path) => (path.startsWith(`${ROOT}/`) ? 'read' : null),
    holdsSpaceAt: (path) => path === ROOT,
  })
  try {
    note.replace('mine, moved\n')
    for (let round = 0; round < 4; round++) await workspace.savedUnder([ROOT])
    expect(workspace.writing).toBe(false)
    expect(d.files.get(PATH)).toBe('mine\n')
  } finally {
    gate()
    providePort('writes.gate', { refuses: () => null, holdsSpaceAt: () => false })
  }
})
