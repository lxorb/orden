import { beforeEach, describe, expect, test, vi } from 'vitest'
import { serveSyncStore } from '../../../../test/sync-store'

interface Fake {
  saved: unknown
  deleted: string[]
  nudged: number
  user: { id: string } | null
  answers: Record<string, Error>
}
const fake = vi.hoisted((): Fake => ({
  saved: null,
  deleted: [],
  nudged: 0,
  user: { id: 'u1' },
  answers: {},
}))
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  stored: () => fake.saved,
}))
vi.mock('../../accounts/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../accounts/src/api')>()),
  account: {
    get user() {
      return fake.user
    },
    me: 'token',
  },
  api: {
    deleteNote: (_token: string, id: string) => {
      const refused = fake.answers[id]
      if (refused) return Promise.reject(refused)
      fake.deleted.push(id)
      return Promise.resolve({ ok: true })
    },
  },
}))
serveSyncStore({
  nudge: () => {
    fake.nudged++
  },
})
const { ApiError } = await import('../../accounts/src/api')
const { syncedCopies } = await import('./synced')
const CLASH = 'Plan (# Name clash 2026-10-05 a1b2c3C #).md'
const tracked = (id: string) => ({ id, version: 1, hash: 'h' })
beforeEach(() => {
  fake.deleted.length = 0
  fake.nudged = 0
  fake.answers = {}
  fake.user = { id: 'u1' }
  fake.saved = {
    account: 'u1',
    mirrors: {
      '/Notes': {
        spaceId: 's1',
        notes: {
          'Plan.md': tracked('n1'),
          [CLASH]: tracked('n2'),
          'Old (conflicted copy 2026-10-05 093612)/inside.md': tracked('n3'),
        },
      },
      '/Work': { spaceId: 's2', notes: { 'Report-DESKTOP-4F2K9QX.md': tracked('n4') } },
    },
  }
})
describe('under v1', () => {
  test('counts the copies the mirrors track, in every space', () => {
    expect(syncedCopies(null).count).toBe(3)
  })
  test('takes each off the account and nothing else, then asks for a pass', async () => {
    await syncedCopies(null).remove()
    expect(fake.deleted).toEqual(['n2', 'n3', 'n4'])
    expect(fake.nudged).toBe(1)
  })
  test('fails when a copy stays on the account, with the others off it and one already gone no failure (lxorb/orden-issues#2604)', async () => {
    const says = (status: number, error: string) => new ApiError(status, error, { error })
    fake.answers = { n2: says(404, 'no such note'), n3: says(403, 'you may only read here') }
    await expect(syncedCopies(null).remove()).rejects.toThrow('you may only read here')
    expect(fake.deleted).toEqual(['n4'])
    expect(fake.nudged).toBe(1)
    fake.answers = { n2: new TypeError('offline') }
    await expect(syncedCopies(null).remove()).rejects.toThrow('offline')
  })
  test('counts none of another account’s', () => {
    fake.user = { id: 'u2' }
    expect(syncedCopies(null).count).toBe(0)
  })
})
describe('under v2', () => {
  test('asks the engine, which knows its tree', async () => {
    const unsync = vi.fn(() => Promise.resolve(2))
    const engine = {
      held: { notes: [], answer: () => Promise.resolve(undefined) },
      store: { read: () => Promise.reject(new Error('unused')) },
      on: () => () => undefined,
      copies: { foreignCopies: () => [{}, {}], unsync },
    }
    const copies = syncedCopies(engine)
    expect(copies.count).toBe(2)
    await copies.remove()
    expect(unsync).toHaveBeenCalledOnce()
    expect(fake.deleted).toEqual([])
    expect(fake.nudged).toBe(1)
  })
})
