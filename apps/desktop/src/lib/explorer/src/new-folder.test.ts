import { beforeEach, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'

const newest = () => [...disk.folders].at(-1) ?? ''
vi.mock('../../platform/src/tauri', (original) => machine(original))
vi.mock('./open', () => ({ inASpace: () => true }))
const { newFolder } = await import('./changes')
beforeEach(() => disk.reset())
const { workspace } = await import('../../workspace/src/api')
vi.spyOn(workspace, 'loadTree').mockResolvedValue()
function filteredView() {
  const entries = ['New folder', 'apples', 'pears'].map((name) => ({ name }))
  for (const { name } of entries) disk.folders.add(`/space/${name}`)
  const view = {
    listing: { path: '/space', own: false, entries },
    filter: 'app',
    search: null,
    get names() {
      return entries.map((one) => one.name).filter((one) => !view.filter || one.includes(view.filter))
    },
    reload: () => {
      entries.push({ name: newest().slice('/space/'.length) })
      return Promise.resolve()
    },
    endSearch: vi.fn(),
    pick: vi.fn(),
    tell: vi.fn(),
    renaming: null as string | null,
  }
  return view
}
test('a new folder made in a space is one undo away, as a folder', async () => {
  await newFolder(filteredView() as never)
  expect(workspace.undone.last).toEqual({ kind: 'create', path: newest(), folder: true })
})
test('a new folder made while a filter hides it is shown, and named under the name native made it with', async () => {
  const view = filteredView()
  await newFolder(view as never)
  expect(disk.folders.size).toBe(4)
  expect(view.filter).toBe('')
  expect(view.renaming).toBe(newest().slice('/space/'.length))
})
test('a new folder never takes a name a folder already has on disk, even one the listing has not shown yet', async () => {
  disk.folders.add('/space/New folder')
  const entries: { name: string }[] = []
  const view = {
    listing: { path: '/space', own: false, entries },
    filter: '',
    search: null,
    get names() {
      return entries.map((one) => one.name)
    },
    reload: () => {
      for (const path of disk.folders) entries.push({ name: path.slice('/space/'.length) })
      return Promise.resolve()
    },
    endSearch: vi.fn(),
    pick: vi.fn(),
    tell: vi.fn(),
    renaming: null as string | null,
  }
  await newFolder(view as never)
  expect([...disk.folders]).toEqual(['/space/New folder', '/space/New folder 2'])
  expect(view.renaming).toBe('New folder 2')
})
