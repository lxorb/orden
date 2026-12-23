import { beforeEach, expect, test, vi } from 'vitest'
import { listing } from '../test/listing'

const disk = vi.hoisted(() => new Set<string>())
vi.mock('../../platform/src/tauri', async (original) => ({
  ...(await original<typeof import('../../platform/src/tauri')>()),
  invoke: (command: string, args: { path: string }) => {
    if (command === 'explorer_list') {
      const names = [...disk].map((path) => path.slice('/space/'.length))
      return Promise.resolve(listing(args.path, names))
    }
    if (command !== 'fresh_folder') return Promise.resolve([])
    let path = args.path
    for (let count = 2; disk.has(path); count += 1) path = `${args.path} ${count}`
    disk.add(path)
    return Promise.resolve(path)
  },
}))
vi.mock('./open', () => ({ inASpace: () => true }))
const { newFolder } = await import('./changes')
const { viewOf } = await import('./view.svelte')
const { workspace } = await import('../../workspace/src/api')
vi.spyOn(workspace, 'loadTree').mockResolvedValue()
beforeEach(() => {
  disk.clear()
  for (const name of ['New folder', 'apples', 'pears']) disk.add(`/space/${name}`)
})
async function shown() {
  const view = viewOf(workspace.openUnsaved('explorer', JSON.stringify({ folder: '/space' }), 'space'))
  await view.appear()
  return view
}
test('a new folder made in a space is one undo away, as a folder', async () => {
  await newFolder(await shown())
  expect(workspace.undone.last).toEqual({ kind: 'create', path: '/space/New folder 2', folder: true })
})
test('a new folder is shown though a filter hides it, and named under the name native made it with', async () => {
  const view = await shown()
  view.filter = 'app'
  disk.add('/space/New folder 2')
  await newFolder(view)
  expect(view.filter).toBe('')
  expect(view.renaming).toBe('New folder 3')
  expect(view.chosen).toEqual(['/space/New folder 3'])
})
test('a new folder made in a folder left meanwhile names nothing in the one gone to', async () => {
  const view = await shown()
  const making = newFolder(view)
  await Promise.all([view.go('/elsewhere'), making])
  await view.reload()
  expect(view.names).toContain('New folder 2')
  expect(view.renaming).toBeNull()
})
