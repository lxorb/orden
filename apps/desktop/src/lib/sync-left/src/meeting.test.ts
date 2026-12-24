import { beforeEach, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'

vi.mock('../../platform/src/tauri', () => machine())
const account = { notes: [] as object[], said: [] as string[] }
vi.mock('../../accounts/src/api', () => ({
  api: {
    changes: () => Promise.resolve({ notes: account.notes, cursor: 1, more: false }),
    said: () => Promise.resolve({ said: account.said }),
  },
}))
const { sha256 } = await import('../../platform/src/api')
const { meeting } = await import('./meeting')
const HERE = { name: 'Plans', root: '/Plans' }
const meets = async (mine: string, theirs: string, said: string[] = []) => {
  disk.files.set('/Plans/plan.md', mine)
  account.notes = [{ id: 'n1', path: 'plan.md', hash: await sha256(theirs), deleted: false }]
  account.said = said
  return meeting('token', [HERE], [{ id: 's1', name: 'Plans', role: 'owner' }])
}
beforeEach(() => disk.reset())
test('a space meets the account’s only where one path holds words the account never had', async () => {
  expect(await meets('mine\n', 'theirs\n')).toEqual([HERE])
  expect(await meets('same\n', 'same\n')).toEqual([])
  expect(await meets('same\r\n', 'same\n')).toEqual([])
  expect(await meets('older\n', 'newer\n', ['n1'])).toEqual([])
})
