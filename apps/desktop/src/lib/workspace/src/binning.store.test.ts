import { disk, machine } from '../../../../test/machine'
import '../../sync-ports'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('../../platform/src/tauri', () => machine())
const { workspace } = await import('./api')
const { account } = await import('../../accounts/src/api')
const { sync } = await import('../../sync-store/src/api')
const ROOT = '/spaces/Notes'
beforeEach(() => {
  disk.reset()
  disk.folders.add(ROOT)
  account.token = 'session'
  account.user = { id: 'u1', email: 'one@example.com', name: null }
  vi.spyOn(sync, 'remoteIdFor').mockReturnValue('s1')
})
afterEach(() => {
  account.token = null
  account.user = null
  vi.restoreAllMocks()
})
const under = (...names: string[]) => names.map((name) => `Work/${name}`)
test.each<[string, string, string[], string[], string?]>([
  ['delete_note', 'a.md', ['a.md'], ['a.md']],
  ['trash_item', 'a.md', ['a.md'], []],
  ['trash_item', 'a.md', ['a.md'], ['a.md'], 'write'],
  ['trash_item', 'p.pdf', ['p.pdf'], ['p.pdf']],
  ['trash_item held', 'Work', under('a.md', 'In/b.md'), under('a.md', 'In/b.md')],
  ['trash_item', 'Work', under('a.md', 'In/b.md'), under('a.md')],
  ['trash_item', 'Work', under('a.md', 'p.pdf'), under('a.md', 'p.pdf')],
  ['trash_item', 'Work', under('a.md'), under('a.md'), 'write'],
])('%s is how %s goes, of %j where the account holds %j', async (command, path, files, held, role = 'owner') => {
  for (const name of files) disk.files.set(`${ROOT}/${name}`, '# words')
  account.spaces = [{ id: 's1', name: 'Notes', role }] as unknown as typeof account.spaces
  vi.spyOn(sync, 'holds').mockImplementation((one) => Promise.resolve(held.some((name) => one === `${ROOT}/${name}`)))
  workspace.changeSpaces(() => [{ id: 'notes', name: 'Notes', root: ROOT }])
  workspace.activeSpaceId = 'notes'
  await workspace.loadTree()
  await workspace.remove(`${ROOT}/${path}`, path === 'Work')
  const [sent, whole] = command.split(' ')
  expect(disk.sent.filter((one) => /^(delete|trash)_/.test(one))).toEqual([`${sent} ${ROOT}/${path}`])
  expect(disk.trash.size).toBe(sent === 'trash_item' && !whole ? 1 : 0)
})
