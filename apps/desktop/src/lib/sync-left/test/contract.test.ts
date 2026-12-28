import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
const hooked = vi.hoisted(() => ({ work: null as (() => Promise<void>) | null, settled: 0 }))
vi.mock('../../accounts/src/api', () => ({
  account: { settling: { doneBy: (work: () => Promise<void>) => (hooked.work = work) } },
}))
vi.mock('../src/settling', () => ({
  settleLocalNotes: () => {
    hooked.settled += 1
    return Promise.resolve()
  },
}))
import { leftRecord } from '../src/api'

const { leaveRecord, spacesLeft } = await leftRecord()

describe('the module stands on its own', () => {
  test('every start loads nothing of it: each part is behind a door', () => {
    const api = readFileSync(join(import.meta.dirname, '../src/api.ts'), 'utf8')
    const statics = [...api.matchAll(/^export \{(?! type).* from '\.\/([a-z.-]+)'/gm)].map((found) => found[1])
    expect(statics).toEqual([])
  })
})
describe('what a sign-out leaves', () => {
  const note = { id: 'n1', version: 4, hash: 'h' }
  const space = { spaceId: 's1', cursor: 4, shared: true, notes: { 'plan.md': note } }
  const leave = (value: unknown) => localStorage.setItem('orden:left-record', JSON.stringify(value))
  test('is read for its own account alone, and for none where no version said whose it is', () => {
    const read = { '/Notes': { ...space, root: '/Notes' } }
    leave({ account: 'u1', seen: true, mirrors: { '/Notes': space, '/Odd': { cursor: 2 } } })
    expect(spacesLeft('u1')).toEqual(read)
    expect(spacesLeft('u2')).toEqual({})
    leave({ '/Notes': space })
    expect(spacesLeft('u1')).toEqual({})
    leave('nonsense')
    expect(spacesLeft('u1')).toEqual({})
  })
  test('is left by the account whose session it is, and what one leaves that it is not of is nothing', () => {
    leave({ account: 'u2', mirrors: { '/Theirs': space }, from: 'guest:g' })
    leaveRecord('u1', () => ({ '/Notes': { ...space, root: '/Notes' } }))
    expect(JSON.parse(localStorage.getItem('orden:left-record') ?? '')).toEqual({ account: 'u2', mirrors: {} })
    leave({ account: 'u1', mirrors: {} })
    leaveRecord('u1', (was) => ({ ...was, '/Notes': { ...space, root: '/Notes' } }))
    expect(Object.keys(spacesLeft('u1'))).toEqual(['/Notes'])
    leaveRecord('u1', (was) => ({ ...was, '/More': { ...space, root: '/More' } }))
    expect(Object.keys(spacesLeft('u1'))).toEqual(['/Notes', '/More'])
  })
})
describe('a sign-in another tab left unanswered (#2341)', () => {
  test('is settled in this tab by asking about local notes once, through the hook the api leaves with the account', async () => {
    expect(hooked.work).not.toBeNull()
    await hooked.work?.()
    expect(hooked.settled).toBe(1)
  })
})
