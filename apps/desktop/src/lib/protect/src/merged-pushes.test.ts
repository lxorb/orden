import { expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { server } from '../test/server'

vi.mock('../../accounts/src/api', async () => (await import('../test/server')).accounts)
const { protection } = await import('./protection.svelte')
const { pulled } = await import('./synced')
const ROOT = '/space'
const PAIRS = [{ root: ROOT, spaceId: 's1' }]
server.holds.add('PUT')
test('a lock another device added stays when this device changes its locks while a push is out', async () => {
  await pulled('token' as never, 'u1', PAIRS)
  await settle()
  server.spaces.s1 = { Private: 'password' }
  protection.set(ROOT, `${ROOT}/Taxes.md`, 'password')
  await settle()
  protection.set(ROOT, `${ROOT}/Diary.md`, 'device')
  await settle()
  server.puts[0]?.land()
  await settle()
  server.puts[1]?.land()
  await settle()
  await pulled('token' as never, 'u1', PAIRS)
  await settle()
  for (const one of server.puts.slice(2)) one.land()
  await settle()
  expect(server.spaces.s1).toEqual({ Private: 'password', 'Taxes.md': 'password', 'Diary.md': 'device' })
  expect(protection.locked(`${ROOT}/Private`)).toBe(true)
})
