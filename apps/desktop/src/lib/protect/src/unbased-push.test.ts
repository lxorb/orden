import { expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { server } from '../test/server'

vi.mock('../../accounts/src/api', async () => (await import('../test/server')).accounts)
const { protection } = await import('./protection.svelte')
const { pulled } = await import('./synced')
const ROOT = '/space'
const PAIRS = [{ root: ROOT, spaceId: 's1' }]
server.holds.add('PUT')
server.refuses = 'GET'
test('a lock set before the first lock pull lands keeps the locks the account holds', async () => {
  server.spaces.s1 = { Private: 'password', 'Taxes.md': 'device' }
  await pulled('token' as never, 'u1', PAIRS)
  await settle()
  protection.set(ROOT, `${ROOT}/Diary.md`, 'password')
  await settle()
  for (const one of server.puts) one.land()
  await settle()
  expect(server.spaces.s1).toEqual({ Private: 'password', 'Taxes.md': 'device' })
  server.refuses = null
  protection.set(ROOT, `${ROOT}/Notes.md`, 'password')
  await settle()
  for (const one of server.puts) one.land()
  await settle()
  expect(server.spaces.s1).toEqual({
    Private: 'password',
    'Taxes.md': 'device',
    'Diary.md': 'password',
    'Notes.md': 'password',
  })
  expect(protection.locked(`${ROOT}/Private`)).toBe(true)
})
