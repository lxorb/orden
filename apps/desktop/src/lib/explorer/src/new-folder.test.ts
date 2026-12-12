import { beforeEach, expect, test, vi } from 'vitest'

const made = vi.hoisted(() => [] as string[])
const disk = vi.hoisted(() => new Set<string>())
vi.mock('../../platform/src/tauri', async (original) => ({
  ...(await original<typeof import('../../platform/src/tauri')>()),
  invoke: (command: string, args: { path: string }) => {
    if (command === 'create_folder') {
      if (!disk.has(args.path)) made.push(args.path)
      disk.add(args.path)
      return Promise.resolve()
    }
    if (command === 'fresh_folder') {
      let path = args.path
      for (let count = 2; disk.has(path); count += 1) path = `${args.path} ${count}`
      disk.add(path)
      made.push(path)
      return Promise.resolve(path)
    }
    return Promise.resolve()
  },
}))
vi.mock('./open', () => ({ inASpace: () => true }))
const { newFolder } = await import('./changes')
beforeEach(() => {
  made.length = 0
  disk.clear()
})
const { workspace } = await import('../../workspace/src/api')
vi.spyOn(workspace, 'loadTree').mockResolvedValue()
function filteredView() {
  const entries = ['New folder', 'apples', 'pears'].map((name) => ({ name }))
  for (const { name } of entries) disk.add(`/space/${name}`)
  const view = {
    listing: { path: '/space', own: false, spaces: true, entries },
    filter: 'app',
    search: null,
    get names() {
      return entries.map((one) => one.name).filter((one) => !view.filter || one.includes(view.filter))
    },
    reload: () => {
      for (const path of made) entries.push({ name: path.slice('/space/'.length) })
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
  const [path = ''] = made
  expect(workspace.undone.last).toEqual({ kind: 'create', path, folder: true })
})
test('a new folder made while a filter hides it is shown, and named under the name native made it with', async () => {
  const view = filteredView()
  await newFolder(view as never)
  expect(made).toHaveLength(1)
  const [path = ''] = made
  expect(view.filter).toBe('')
  expect(view.renaming).toBe(path.slice('/space/'.length))
})
test('a new folder never takes a name a folder already has on disk, even one the listing has not shown yet', async () => {
  disk.add('/space/New folder')
  const entries: { name: string }[] = []
  const view = {
    listing: { path: '/space', own: false, spaces: true, entries },
    filter: '',
    search: null,
    get names() {
      return entries.map((one) => one.name)
    },
    reload: () => {
      for (const path of disk) entries.push({ name: path.slice('/space/'.length) })
      return Promise.resolve()
    },
    endSearch: vi.fn(),
    pick: vi.fn(),
    tell: vi.fn(),
    renaming: null as string | null,
  }
  await newFolder(view as never)
  expect(made).toEqual(['/space/New folder 2'])
  expect(view.renaming).toBe('New folder 2')
})
