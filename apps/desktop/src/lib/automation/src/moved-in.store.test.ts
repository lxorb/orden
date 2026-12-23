import { beforeEach, describe, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { memoryStorage } from '../../../../test/disk'

vi.mock('../../platform/src/tauri', (original) => machine(original))
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('../../workspace/src/api')
const { movedIn } = await import('./moving')
const ROOT = '/space'
beforeEach(async () => {
  disk.reset()
  disk.folders.add(`${ROOT}/a`)
  disk.folders.add(`${ROOT}/b`)
  disk.files.set(`${ROOT}/a/AGENTS.md`, 'a note')
  disk.files.set(`${ROOT}/a/x.md`, 'the x in a')
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: ROOT }])
  workspace.activeSpaceId = 's'
  workspace.tabs = []
  workspace.undone.stack = []
  await workspace.loadTree()
})
describe('a move to another folder', () => {
  test('keeps the name', async () => {
    await expect(movedIn(ROOT, 'a/AGENTS.md', 'AGENTS.md')).resolves.toBe('AGENTS.md')
    expect(disk.files.get(`${ROOT}/AGENTS.md`)).toBe('a note')
    expect(disk.files.has(`${ROOT}/a/AGENTS.md`)).toBe(false)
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
    expect(disk.files.get(`${ROOT}/a/x.md`)).toBe('the x in a')
  })
})
describe('the stop on the way', () => {
  test('is a free name where both ends of the two-step are taken', async () => {
    disk.files.set(`${ROOT}/b/x.md`, 'the x in b')
    disk.files.set(`${ROOT}/a/y.md`, 'the y in a')
    await workspace.loadTree()
    await expect(movedIn(ROOT, 'a/x.md', 'b/y.md')).resolves.toBe('b/y.md')
    expect(disk.files.get(`${ROOT}/b/y.md`)).toBe('the x in a')
    expect(disk.files.get(`${ROOT}/b/x.md`)).toBe('the x in b')
    expect(disk.files.get(`${ROOT}/a/y.md`)).toBe('the y in a')
    expect([...disk.files.keys()].filter((one) => one.includes(' 2'))).toEqual([])
  })
})
describe('a move under a new name', () => {
  test('refused where it lands is taken, and nothing is renamed on the way', async () => {
    disk.files.set(`${ROOT}/b/x.md`, 'the x in b')
    disk.files.set(`${ROOT}/b/y.md`, 'the y in b')
    await workspace.loadTree()
    await expect(movedIn(ROOT, 'a/x.md', 'b/y.md')).rejects.toThrow('already there')
    expect(disk.files.get(`${ROOT}/a/x.md`)).toBe('the x in a')
    expect(disk.files.get(`${ROOT}/b/y.md`)).toBe('the y in b')
  })
  test('goes through a stop that is free', async () => {
    await movedIn(ROOT, 'a/x.md', 'b/y.md')
    expect(disk.files.get(`${ROOT}/b/y.md`)).toBe('the x in a')
    expect(disk.files.has(`${ROOT}/a/x.md`)).toBe(false)
  })
  test('is not stopped by a file under the old name where it lands', async () => {
    disk.files.set(`${ROOT}/b/x.md`, 'the x in b')
    await workspace.loadTree()
    await expect(movedIn(ROOT, 'a/x.md', 'b/y.md')).resolves.toBe('b/y.md')
    expect(disk.files.get(`${ROOT}/b/y.md`)).toBe('the x in a')
    expect(disk.files.get(`${ROOT}/b/x.md`)).toBe('the x in b')
    expect(disk.files.has(`${ROOT}/a/x.md`)).toBe(false)
  })
})
