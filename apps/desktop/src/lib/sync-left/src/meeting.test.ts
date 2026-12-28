import { beforeEach, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'

const listing = { fails: false, blind: false }
vi.mock('../../platform/src/tauri', () =>
  machine({
    invoke: async (command: string, args?: Record<string, unknown>) => {
      const answer = await disk.invoke(command, args)
      if (command !== 'read_tree') return answer
      if (listing.fails) throw new Error('the folder did not list')
      return listing.blind ? { ...(answer as object), children: [], unlisted: true } : answer
    },
  }),
)
interface Page {
  notes: object[]
  cursor: number
  more: boolean
}
const account = { pages: [] as (Page | null)[], said: [] as string[] | null }
vi.mock('../../accounts/src/api', () => ({
  api: {
    changes: (_token: string, _space: string, since: number) => {
      const page = account.pages[since]
      return page ? Promise.resolve(page) : Promise.reject(new Error('offline'))
    },
    said: () => (account.said ? Promise.resolve({ said: account.said }) : Promise.reject(new Error('offline'))),
  },
}))
const { sha256 } = await import('../../platform/src/api')
const { meeting } = await import('./meeting')
const HERE = { name: 'Plans', root: '/Plans' }
const THERE = [{ id: 's1', name: 'Plans', role: 'owner' }]
const noted = async (path: string, words: string) => ({ id: path, path, hash: await sha256(words), deleted: false })
const meets = async (mine: string, theirs: string, said: string[] | null = []) => {
  disk.files.set('/Plans/plan.md', mine)
  account.pages = [{ notes: [await noted('plan.md', theirs)], cursor: 1, more: false }]
  account.said = said
  return meeting('token', [HERE], THERE)
}
beforeEach(() => {
  disk.reset()
  Object.assign(listing, { fails: false, blind: false })
})
test('a space meets the account’s only where one path holds words the account never had', async () => {
  expect(await meets('mine\n', 'theirs\n')).toEqual([HERE])
  expect(await meets('same\n', 'same\n')).toEqual([])
  expect(await meets('same\r\n', 'same\n')).toEqual([])
  expect(await meets('older\n', 'newer\n', ['plan.md'])).toEqual([])
  expect(await meets('older\n', 'newer\n', null)).toEqual([HERE])
  disk.files.set('/Plans/other.md', 'mine\n')
  const plan = await noted('plan.md', 'newer\n')
  account.pages = [{ notes: [plan, await noted('other.md', 'theirs\n')], cursor: 1, more: false }]
  account.said = ['plan.md']
  expect(await meeting('token', [HERE], THERE)).toEqual([HERE])
})
test('a space is taken for the same only once every list was read to its end (lxorb/orden-issues#3085)', async () => {
  expect(await meets('same\n', 'same\n')).toEqual([])
  const asks = async (why: string, remote: typeof THERE | null = THERE) =>
    expect.soft(await meeting('token', [HERE], remote), why).toEqual([HERE])
  const [first] = account.pages
  account.pages = []
  await asks('no page came')
  account.pages = [{ ...first!, more: true }]
  await asks('only the first page came')
  account.pages = [{ ...first!, more: true, cursor: 0 }]
  await asks('the list stopped before its end')
  account.pages = [first!]
  listing.fails = true
  await asks('the folder did not list')
  Object.assign(listing, { fails: false, blind: true })
  await asks('the folder listed in part')
  listing.blind = false
  disk.unreadable.add('/Plans/plan.md')
  await asks('a note could not be read')
  disk.unreadable.clear()
  expect(await meeting('token', [HERE], THERE)).toEqual([])
  await asks('the spaces of the account never came', null)
})
