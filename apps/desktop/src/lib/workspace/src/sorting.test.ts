import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import { serveSyncStore } from '../../../../test/sync-store'

const sent = vi.hoisted(() => [] as string[])
vi.mock('../../accounts/src/api', () => ({
  account: { signIn: {}, spaces: [], loadSpaces: () => Promise.resolve() },
  api: {
    saveSpacePart: (_by: unknown, _id: string, _part: string, { sort }: { sort: string }) => {
      sent.push(sort)
      return Promise.resolve({ sort })
    },
  },
}))
const store = memoryStorage()
vi.stubGlobal('localStorage', store)
serveSyncStore({ remoteIdFor: () => 'remote' })
const { SpaceSorting, SORT_KEY: STORAGE_KEY } = await import('../../tree/src/api')
const ROOT = '/spaces/Notes'
const made = () => new SpaceSorting()
const modeOf = (sorting: InstanceType<typeof SpaceSorting>, root: string) => sorting.formerOf(root)
beforeEach(() => {
  store.clear()
  sent.length = 0
})
describe('the order a space is read in', () => {
  test('was by name until somebody chose', () => {
    expect(modeOf(made(), ROOT)).toBe('name')
  })
  test('settled into arranged by hand, is kept here and sent to the account at once', async () => {
    const sorting = made()
    void sorting.adopt(ROOT, { sort: 'name' }, 'account')
    sorting.settle(ROOT)
    expect(modeOf(sorting, ROOT)).toBe('manual')
    await vi.waitFor(() => expect(sent).toEqual(['manual']))
    expect(modeOf(made(), ROOT)).toBe('manual')
    void sorting.adopt(ROOT, { sort: 'manual' }, 'account')
    void sorting.adopt(ROOT, { sort: 'modified-desc' }, 'account')
    expect(modeOf(sorting, ROOT)).toBe('modified-desc')
    expect(sent).toEqual(['manual'])
  })
  test('what this machine chose before is taken over once, from where it kept it', () => {
    store.setItem('orden:list-order', JSON.stringify({ [ROOT]: 'modified-desc', '/other': 'sideways' }))
    const sorting = made()
    expect(modeOf(sorting, ROOT)).toBe('modified-desc')
    expect(modeOf(sorting, '/other')).toBe('name')
    expect(JSON.parse(store.getItem(STORAGE_KEY) ?? '{}')[ROOT].mode).toBe('modified-desc')
    store.setItem('orden:list-order', JSON.stringify({ [ROOT]: 'created-asc' }))
    expect(modeOf(made(), ROOT)).toBe('modified-desc')
  })
  test('meets an account that has none: this machine’s stands, and is sent up', async () => {
    store.setItem('orden:list-order', JSON.stringify({ [ROOT]: 'manual' }))
    const sorting = made()
    void sorting.adopt(ROOT, { sort: 'name' }, 'account')
    expect(modeOf(sorting, ROOT)).toBe('manual')
    await vi.waitFor(() => expect(sent).toEqual(['manual']))
  })
  test('meets an account that has one: the account’s is taken, from then on', () => {
    const sorting = made()
    void sorting.adopt(ROOT, { sort: 'manual' }, 'account')
    expect(modeOf(sorting, ROOT)).toBe('manual')
    void sorting.adopt(ROOT, { sort: 'created-desc' }, 'account')
    expect(modeOf(sorting, ROOT)).toBe('created-desc')
    expect(sent).toEqual([])
  })
  test('reads an order it has never heard of as by name', () => {
    const sorting = made()
    void sorting.adopt(ROOT, { sort: 'by-colour' }, 'account')
    expect(modeOf(sorting, ROOT)).toBe('name')
  })
  test('follows its space folder, and is forgotten with it', () => {
    const sorting = made()
    sorting.settle(ROOT)
    sorting.spaceMoved(ROOT, '/spaces/Work')
    expect(modeOf(sorting, '/spaces/Work')).toBe('manual')
    expect(modeOf(sorting, ROOT)).toBe('name')
    sorting.forget('/spaces/Work')
    expect(modeOf(sorting, '/spaces/Work')).toBe('name')
  })
})
describe('a choice the account has not heard yet', () => {
  test('stands against a listing that arrives before it lands, and is sent again', async () => {
    const sorting = made()
    void sorting.adopt(ROOT, { sort: 'name' }, 'account')
    sent.length = 0
    sorting.settle(ROOT)
    void sorting.adopt(ROOT, { sort: 'name' }, 'account')
    expect(modeOf(sorting, ROOT)).toBe('manual')
    await vi.waitFor(() => expect(sent.length).toBeGreaterThan(0))
    expect(sent.every((one) => one === 'manual')).toBe(true)
  })
})
describe('an account whose listing says nothing of the order', () => {
  test('is not folded with nor sent to, and the order chosen here stands until it does', async () => {
    store.setItem('orden:list-order', JSON.stringify({ [ROOT]: 'manual' }))
    const sorting = made()
    for (let pass = 0; pass < 3; pass++) void sorting.adopt(ROOT, { sort: undefined }, 'account')
    expect(modeOf(sorting, ROOT)).toBe('manual')
    await new Promise((settled) => setTimeout(settled, 50))
    expect(sent).toEqual([])
    void sorting.adopt(ROOT, { sort: 'name' }, 'account')
    expect(modeOf(sorting, ROOT)).toBe('manual')
    await vi.waitFor(() => expect(sent).toEqual(['manual']))
  })
})
