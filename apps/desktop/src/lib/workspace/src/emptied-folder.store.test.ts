import { beforeEach, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { memoryStorage } from '../../../../test/disk'

vi.mock('../../platform/src/tauri', (original) => machine(original))
vi.stubGlobal('localStorage', memoryStorage())
disk.spaces = ['/s']
const { workspace } = await import('./workspace.svelte')
const binned = () =>
  disk.sent.flatMap((one) => (one.startsWith('trash_item ') ? [one.slice('trash_item '.length)] : []))
beforeEach(async () => {
  await workspace.writesSettled()
  disk.reset()
  disk.folders.add('/s').add('/s/A').add('/s/B')
  disk.files.set('/s/A/only.md', '# only\n')
  disk.files.set('/s/B/one.md', '# one\n')
  disk.files.set('/s/B/two.md', '# two\n')
  disk.files.set('/s/top.md', '# top\n')
  workspace.undone.stack = []
  workspace.changeSpaces(() => [{ id: 'S', name: 's', root: '/s' }])
  workspace.activeSpaceId = 'S'
  await workspace.loadTree()
})
test('the last thing in a folder deleted takes the folder along, and one undo brings both back', async () => {
  await workspace.remove('/s/A/only.md', false)
  expect(binned()).toEqual(['/s/A'])
  expect(disk.folders.has('/s/A')).toBe(false)
  expect(disk.files.has('/s/A/only.md')).toBe(false)
  await workspace.undoFileAction()
  expect(disk.folders.has('/s/A')).toBe(true)
  expect(disk.files.get('/s/A/only.md')).toBe('# only\n')
})
test('a folder with something left in it stays, and the space itself is never taken', async () => {
  await workspace.remove('/s/B/one.md', false)
  expect(binned()).toEqual(['/s/B/one.md'])
  expect(disk.folders.has('/s/B')).toBe(true)
  await workspace.remove('/s/top.md', false)
  expect(disk.folders.has('/s')).toBe(true)
})
test('every visible thing of a folder deleted together goes as the folder, once', async () => {
  await workspace.removeMany(['/s/B/one.md', '/s/B/two.md'], true)
  expect(binned()).toEqual(['/s/B'])
  expect(disk.folders.has('/s/B')).toBe(false)
})
test('a deletion the disk refuses is said, and the row comes back', async () => {
  const invoke = disk.invoke.bind(disk)
  const spy = vi
    .spyOn(disk, 'invoke')
    .mockImplementation((command, args) =>
      command === 'trash_item' ? Promise.reject(new Error('refused')) : invoke(command, args),
    )
  await expect(workspace.remove('/s/top.md', false)).rejects.toThrow('refused')
  spy.mockRestore()
  expect(workspace.tree?.children.map((one) => one.name)).toContain('top.md')
})
