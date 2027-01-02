import { beforeEach, expect, test, vi } from 'vitest'
import { providePort } from '@orden/contracts'
import { SpaceRoles } from '../../../../test/roles'
import { memoryStorage } from '../../../../test/storage'

const held = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(held))
const asked = vi.hoisted(() => ({ paths: [] as string[][], answer: false }))
providePort('chats', {
  list: () => Promise.resolve([]),
  chatAt: () => Promise.resolve(null),
  part: () => Promise.resolve(null),
  offer: () => Promise.resolve(),
  openLink: () => Promise.resolve(),
  mayDelete: (paths) => {
    asked.paths.push([...paths])
    return Promise.resolve(asked.answer)
  },
})
const { removeAsking } = await import('./row-menu')
const { workspace } = await import('../../workspace/src/api')
const { prompt } = await import('../../ui-kit/src/api')
const theirs = new SpaceRoles()
type Entry = import('../../workspace/src/api').Entry
const entry = (path: string, children?: Entry[]): Entry => ({
  name: path.split('/').pop() ?? path,
  path,
  is_dir: children !== undefined,
  modified: 0,
  created: 0,
  children: children ?? [],
})
beforeEach(() => {
  asked.paths = []
  asked.answer = false
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/s' }])
  workspace.activeSpaceId = 's'
  workspace.tree = entry('/s', [
    entry('/s/Trip', [entry('/s/Trip/Plans.chat'), entry('/s/Trip/Notes.md')]),
    entry('/s/loose.md'),
  ])
})
test('deleting a folder asks about the chats inside it, and Cancel keeps the folder', async () => {
  const removing = vi.spyOn(workspace, 'removeMany').mockResolvedValue([])
  await removeAsking(['/s/Trip'])
  expect(asked.paths).toEqual([['/s/Trip/Plans.chat']])
  expect(removing).not.toHaveBeenCalled()
  removing.mockRestore()
})
test('nothing is asked or deleted in a space shared to be read', async () => {
  theirs.add('/s')
  const removing = vi.spyOn(workspace, 'removeMany').mockResolvedValue([])
  await removeAsking(['/s/Trip', '/s/loose.md'])
  expect([asked.paths, removing.mock.calls]).toEqual([[], []])
  removing.mockRestore()
  theirs.clear()
})
test('of a pick with something archived hidden in a folder, the folder stays and the rest goes', async () => {
  workspace.archive.change('/s', ['Trip/Notes.md'], [])
  const removing = vi.spyOn(workspace, 'removeMany').mockResolvedValue([])
  const said = vi.spyOn(prompt, 'confirm').mockResolvedValue(false)
  await removeAsking(['/s/Trip', '/s/loose.md'])
  await removeAsking(['/s/Trip/Notes.md'])
  expect(removing.mock.calls.map(([paths]) => paths)).toEqual([['/s/loose.md'], ['/s/Trip/Notes.md']])
  expect(said.mock.calls.map(([, asks]) => asks.title)).toEqual(['Nothing archived is deleted'])
  expect(asked.paths).toEqual([])
  removing.mockRestore()
  said.mockRestore()
  workspace.archive.forget('/s')
})
test('a delete with no chat in it asks nothing', async () => {
  const removing = vi.spyOn(workspace, 'removeMany').mockResolvedValue([])
  await removeAsking(['/s/loose.md'])
  expect(asked.paths).toEqual([])
  expect(removing).toHaveBeenCalledOnce()
  removing.mockRestore()
})
