import { beforeEach, describe, expect, test, vi } from 'vitest'

const disk = vi.hoisted(() => ({ current: null as import('../../../../test/disk').Disk | null }))
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args?: Record<string, unknown>) => {
    if (!disk.current) throw new Error('no disk')
    return disk.current.invoke(command, args)
  },
}))
const { Disk, memoryStorage } = await import('../../../../test/disk')
const hard = new Disk()
disk.current = hard
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('../../workspace/src/api')
const { movedIn } = await import('./moving')
const ROOT = '/space'
beforeEach(async () => {
  hard.reset()
  hard.folders.add(`${ROOT}/a`)
  hard.folders.add(`${ROOT}/b`)
  hard.files.set(`${ROOT}/a/AGENTS.md`, 'a note')
  hard.files.set(`${ROOT}/a/x.md`, 'the x in a')
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: ROOT }])
  workspace.activeSpaceId = 's'
  workspace.tabs = []
  workspace.undone.stack = []
  await workspace.loadTree()
})
describe('a note called AGENTS.md', () => {
  test('moves to the top of the space under its name like any note', async () => {
    await expect(movedIn(ROOT, 'a/AGENTS.md', 'AGENTS.md')).resolves.toBe('AGENTS.md')
    expect(hard.files.get(`${ROOT}/AGENTS.md`)).toBe('a note')
    expect(hard.files.has(`${ROOT}/a/AGENTS.md`)).toBe(false)
  })
  test('a note moved to the top may take the name', async () => {
    await expect(movedIn(ROOT, 'a/x.md', 'agents.md')).resolves.toBe('agents.md')
    expect(hard.files.get(`${ROOT}/agents.md`)).toBe('the x in a')
  })
})
describe('moveMany', () => {
  test('a refusal moveMany gives is an error, not a success', async () => {
    const refused = vi.spyOn(workspace, 'moveMany').mockResolvedValue(false)
    try {
      await expect(movedIn(ROOT, 'a/x.md', 'b/x.md')).rejects.toThrow('refused')
      await expect(movedIn(ROOT, 'a/x.md', 'b/y.md')).rejects.toThrow('refused')
    } finally {
      refused.mockRestore()
    }
    expect(hard.files.get(`${ROOT}/a/x.md`)).toBe('the x in a')
  })
  test('answers whether it moved', async () => {
    await expect(workspace.moveMany([`${ROOT}/a/x.md`], `${ROOT}/b`)).resolves.toBe(true)
  })
})
describe('the stop on the way', () => {
  test('is a free name where both ends of the two-step are taken', async () => {
    hard.files.set(`${ROOT}/b/x.md`, 'the x in b')
    hard.files.set(`${ROOT}/a/y.md`, 'the y in a')
    await workspace.loadTree()
    await expect(movedIn(ROOT, 'a/x.md', 'b/y.md')).resolves.toBe('b/y.md')
    expect(hard.files.get(`${ROOT}/b/y.md`)).toBe('the x in a')
    expect(hard.files.get(`${ROOT}/b/x.md`)).toBe('the x in b')
    expect(hard.files.get(`${ROOT}/a/y.md`)).toBe('the y in a')
    expect([...hard.files.keys()].filter((one) => one.includes(' 2'))).toEqual([])
  })
})
describe('a move under a new name', () => {
  test('refused where it lands is taken, and nothing is renamed on the way', async () => {
    hard.files.set(`${ROOT}/b/x.md`, 'the x in b')
    hard.files.set(`${ROOT}/b/y.md`, 'the y in b')
    await workspace.loadTree()
    await expect(movedIn(ROOT, 'a/x.md', 'b/y.md')).rejects.toThrow('already there')
    expect(hard.files.get(`${ROOT}/a/x.md`)).toBe('the x in a')
    expect(hard.files.get(`${ROOT}/b/y.md`)).toBe('the y in b')
  })
  test('goes through a stop that is free', async () => {
    await movedIn(ROOT, 'a/x.md', 'b/y.md')
    expect(hard.files.get(`${ROOT}/b/y.md`)).toBe('the x in a')
    expect(hard.files.has(`${ROOT}/a/x.md`)).toBe(false)
  })
  test('is not stopped by a file under the old name where it lands', async () => {
    hard.files.set(`${ROOT}/b/x.md`, 'the x in b')
    await workspace.loadTree()
    await expect(movedIn(ROOT, 'a/x.md', 'b/y.md')).resolves.toBe('b/y.md')
    expect(hard.files.get(`${ROOT}/b/y.md`)).toBe('the x in a')
    expect(hard.files.get(`${ROOT}/b/x.md`)).toBe('the x in b')
    expect(hard.files.has(`${ROOT}/a/x.md`)).toBe(false)
  })
})
