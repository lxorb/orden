import { beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { server } from '../test/server'

vi.mock('../../accounts/src/api', async () => (await import('../test/server')).accounts)
const { protection } = await import('./protection.svelte')
const { pulled } = await import('./synced')
const ROOT = '/space'
const PAIRS = [{ root: ROOT, spaceId: 's1' }]
beforeEach(async () => {
  await protection.forget(ROOT)
  server.spaces = {}
  server.puts = []
  server.gets = []
  server.refuses = null
  server.holds.clear()
  server.holds.add('PUT')
  await pulled('token' as never, 'u1', PAIRS)
  await settle()
})
describe('the locks a space sends the account', () => {
  test('for a lock set before the first pull lands, keep the locks the account holds', async () => {
    await protection.forget(ROOT)
    server.puts = []
    server.refuses = 'GET'
    server.spaces.s1 = { Private: 'password', 'Taxes.md': 'device' }
    protection.set(ROOT, `${ROOT}/Diary.md`, 'password')
    await settle()
    for (const one of server.puts) one.land()
    await settle()
    expect(server.spaces.s1).toEqual({ Private: 'password', 'Taxes.md': 'device', 'Diary.md': 'password' })
    expect(protection.locked(`${ROOT}/Private`)).toBe(true)
  })
  test('go to the new space of the account a space is paired with again', async () => {
    server.holds.clear()
    protection.set(ROOT, `${ROOT}/Diary.md`, 'password')
    await settle()
    server.remote = 's2'
    await pulled('token' as never, 'u1', [{ root: ROOT, spaceId: 's2' }])
    await settle()
    server.remote = 's1'
    expect(protection.ways(ROOT)).toEqual({ 'Diary.md': 'password' })
    expect(server.spaces).toEqual({ s1: { 'Diary.md': 'password' }, s2: { 'Diary.md': 'password' } })
  })
  test('go one push at a time, so an older one can never land last', async () => {
    protection.set(ROOT, `${ROOT}/A.md`, 'password')
    await settle()
    protection.set(ROOT, `${ROOT}/B.md`, 'password')
    await settle()
    expect(server.puts).toHaveLength(1)
    server.puts[0]?.land()
    await settle()
    expect(server.puts.map((one) => one.body)).toMatchObject([
      { protected: { 'A.md': 'password' } },
      { protected: { 'A.md': 'password', 'B.md': 'password' } },
    ])
    server.puts[1]?.land()
    await settle()
    await pulled('token' as never, 'u1', PAIRS)
    await settle()
    expect(protection.locked(`${ROOT}/B.md`)).toBe(true)
  })
  test('taken off or renamed while the account could not be reached stay so once it can', async () => {
    server.holds.clear()
    protection.set(ROOT, `${ROOT}/Diary.md`, 'password')
    protection.set(ROOT, `${ROOT}/Plans.md`, 'password')
    await settle()
    server.refuses = 'PUT'
    protection.set(ROOT, `${ROOT}/Diary.md`, null)
    protection.moved(`${ROOT}/Plans.md`, `${ROOT}/Old.md`, ROOT)
    await settle()
    expect(server.spaces.s1).toEqual({ 'Diary.md': 'password', 'Plans.md': 'password' })
    server.refuses = null
    await pulled('token' as never, 'u1', PAIRS)
    await settle()
    expect(protection.ways(ROOT)).toEqual({ 'Old.md': 'password' })
    expect(server.spaces.s1).toEqual({ 'Old.md': 'password' })
  })
  test('carry what the account last held, and take the map it merged them into', async () => {
    server.spaces = { s1: { 'Plans.md': 'password' } }
    await pulled('token' as never, 'u1', PAIRS)
    await settle()
    protection.set(ROOT, `${ROOT}/Taxes.md`, 'password')
    await settle()
    expect(server.puts.at(-1)?.body).toEqual({
      protected: { 'Plans.md': 'password', 'Taxes.md': 'password' },
      base: { 'Plans.md': 'password' },
    })
    const merged = { 'Plans.md': 'password', 'Diary.md': 'device', 'Taxes.md': 'password' }
    server.spaces = { s1: { 'Plans.md': 'password', 'Diary.md': 'device' } }
    server.puts.at(-1)?.land()
    await settle()
    expect(protection.ways(ROOT)).toEqual(merged)
    protection.set(ROOT, `${ROOT}/Plans.md`, null)
    await settle()
    expect(server.puts.at(-1)?.body).toMatchObject({ base: merged })
    server.puts.at(-1)?.land()
    await settle()
  })
})
